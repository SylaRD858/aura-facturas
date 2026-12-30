'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { abrir, norm } = require('./db');
const { crear, ErrorUsuario, REF } = require('./facturas');

const PUB = path.join(__dirname, '..', 'public');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
const DIAS = 90;
// Dinero y propiedades: solo para quien tiene el permiso.
const PRIVADO = new Set(['dinero', 'fijo', 'deuda', 'deudapago', 'guardado', 'guardadomov', 'propiedades', 'propiedad', 'alquiler', 'rentapago', 'cargo']);

function crearServidor({ dir, codigoInicial = '', proxy = false, hoy, irA } = {}) {
  const db = abrir(dir);
  const F = crear(db, hoy ? { hoy } : {}); const hoyEs = hoy || (() => new Date().toLocaleDateString('en-CA'));
  const mal = (m, st) => { throw new ErrorUsuario(m, st); }; const { D, I } = F; const c = { hoy: hoyEs, dinero: D };
  const P = require('./propiedades')(db, c); const Maq = require('./impresoras')(db, c); const R = require('./resumen')(db, { hoy: hoyEs, D, I, P, M: Maq }); const Avisos = require('./push')(db, { F, mal, ...(irA ? { ir: irA } : {}) });
  const borrarDinero = (id) => D.borrar(id, { propiedades: P });
  // Facturas de los servicios mensuales: al arrancar y cada 10 minutos.
  const tocar = () => { try { const n = F.generar(); if (n) console.log(`Mensualidades: ${n} facturas`); } catch (e) { console.error('mensualidades:', e); } try { P.generar(); } catch (e) { console.error('alquileres:', e); } };
  // Un aviso al día en el teléfono, desde las 8, solo a quien tenga algo que atender.
  const diario = () => { try { if (new Date().getHours() < 8 || F.ajuste('avisado') === hoyEs()) return; F.poner('avisado', hoyEs()); const l = db.prepare('SELECT id,finanzas FROM usuarios WHERE quitado=0').all().filter((u) => R.avisos(u).length).map((u) => u.id); if (l.length) Avisos.tocar(l); } catch (e) { console.error('avisos:', e); } };
  tocar(); const reloj = setInterval(() => { tocar(); diario(); }, 10 * 60000); reloj.unref();

  // --- Acceso: cada persona con su usuario ---
  const q = (s) => db.prepare(s);
  const hayUsuarios = () => !!q('SELECT 1 FROM usuarios WHERE quitado=0').get();
  const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
  const cifrar = (clave, sal = crypto.randomBytes(16).toString('hex')) => new Promise((ok, mal) =>
    crypto.scrypt(clave, sal, 64, (e, k) => (e ? mal(e) : ok(`${sal}:${k.toString('hex')}`))));
  const coincide = async (clave, guardada) => {
    const b = Buffer.from(await cifrar(clave, guardada.split(':')[0])); const a = Buffer.from(guardada);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const intentos = new Map();
  const ipDe = (req) => (proxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
  const frenar = (req) => { const t = intentos.get(ipDe(req)); if (t && t.n >= 8 && Date.now() < t.hasta) throw new ErrorUsuario('Demasiados intentos. Espera 15 minutos.', 429); };
  function fallo(req) {
    if (intentos.size > 5000) intentos.clear();
    const t = intentos.get(ipDe(req));
    intentos.set(ipDe(req), { n: t && Date.now() < t.hasta ? t.n + 1 : 1, hasta: Date.now() + 15 * 60000 });
  }
  const galleta = (req) => /(?:^|;\s*)sesion=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  const quien = (req) => { const g = galleta(req); return g ? q('SELECT u.id,u.nombre,u.usuario,u.admin,u.finanzas FROM sesiones s JOIN usuarios u ON u.id=s.usuario_id WHERE s.id=? AND s.vence>? AND u.quitado=0').get(sha(g), Date.now()) : undefined; };
  function abrirSesion(res, id) {
    const t = crypto.randomBytes(32).toString('base64url');
    q('DELETE FROM sesiones WHERE vence<?').run(Date.now());
    q('INSERT INTO sesiones(id,vence,usuario_id) VALUES(?,?,?)').run(sha(t), Date.now() + DIAS * 864e5, id);
    ponerGalleta(res, t);
  }
  const ponerGalleta = (res, t) => res.setHeader('Set-Cookie', `sesion=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DIAS * 86400}${proxy ? '; Secure' : ''}`);
  // los 90 días cuentan desde la última vez que se usa (se renueva como mucho una vez al día)
  function renovar(req, res) {
    const g = galleta(req), n = Date.now();
    if (q('UPDATE sesiones SET vence=? WHERE id=? AND vence<?').run(n + DIAS * 864e5, sha(g), n + (DIAS - 1) * 864e5).changes) ponerGalleta(res, g);
  }
  const usuarios = () => q('SELECT id,nombre,usuario,admin,finanzas FROM usuarios WHERE quitado=0 ORDER BY id').all().map((u) => ({ ...u, admin: !!u.admin, finanzas: !!u.finanzas }));
  async function guardarUsuario(id, d, admin = 0) {
    const nombre = String(d.nombre || '').trim().slice(0, 60); const usuario = norm(d.usuario).slice(0, 40);
    if (!nombre) throw new ErrorUsuario('Escribe el nombre.');
    if (!/^[a-z0-9._-]{3,40}$/.test(usuario)) throw new ErrorUsuario('El usuario lleva al menos 3 letras o números, sin espacios.');
    const clave = id && !d.clave ? null : await cifrar(claveValida(d.clave));
    const otro = q('SELECT id,quitado FROM usuarios WHERE usuario=?').get(usuario);
    if (otro && otro.id !== id && !otro.quitado) throw new ErrorUsuario('Ya hay alguien con ese usuario.');
    if (otro && otro.id !== id) q("UPDATE usuarios SET usuario=usuario||'#'||id WHERE id=?").run(otro.id); // era de alguien quitado
    if (!id) return Number(q('INSERT INTO usuarios(nombre,usuario,clave,admin,finanzas) VALUES(?,?,?,?,?)').run(nombre, usuario, clave, admin, admin || d.finanzas ? 1 : 0).lastInsertRowid);
    if (!q('UPDATE usuarios SET nombre=?,usuario=?,clave=COALESCE(?,clave) WHERE id=? AND quitado=0').run(nombre, usuario, clave, id).changes) throw new ErrorUsuario('Ese usuario ya no existe.', 404);
    if (d.finanzas !== undefined) q('UPDATE usuarios SET finanzas=? WHERE id=? AND admin=0').run(d.finanzas ? 1 : 0, id);
    return id;
  }
  const claveValida = (c) => { if (typeof c !== 'string' || c.length < 8 || c.length > 200) throw new ErrorUsuario('La clave debe tener al menos 8 caracteres.'); return c; };

  const json = (res, d, st = 200) => { res.writeHead(st, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(d)); };
  async function crudo(req, max) {
    const p = []; let n = 0;
    for await (const d of req) { n += d.length; if (n > max) throw new ErrorUsuario('El archivo es demasiado grande.', 413); p.push(d); }
    return Buffer.concat(p);
  }
  async function cuerpo(req, max = 1024 * 1024) {
    const b = await crudo(req, max); if (!b.length) return {};
    try { const x = JSON.parse(b); return x && typeof x === 'object' ? x : {}; } catch { throw new ErrorUsuario('Datos inválidos.'); }
  }
  const noExiste = (res) => { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('No existe.'); };
  function estatico(req, res, ruta) {
    const f = path.normalize(path.join(PUB, ruta === '/' ? 'index.html' : ruta));
    if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return noExiste(res);
    const st = fs.statSync(f); const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const h = { ETag: etag, 'Cache-Control': ruta.startsWith('/lib/') ? 'public, max-age=604800' : 'no-cache' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); return res.end(); }
    res.writeHead(200, { ...h, 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream', 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(f).pipe(res);
  }
  const logo = (res, id) => {
    const l = F.logo(id); if (!l) return noExiste(res);
    res.writeHead(200, { 'Content-Type': l.tipo, 'Cache-Control': 'private, max-age=31536000' }); return res.end(Buffer.from(l.logo));
  };

  async function atender(req, res) {
    const u = new URL(req.url, 'http://x'); const ruta = decodeURIComponent(u.pathname); const M = req.method;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");

    // Enlace que recibe el cliente: solo ve esa factura.
    let m = /^\/f\/([\w-]{20})(?:\/(datos|logo))?$/.exec(ruta);
    if (m) {
      if (M !== 'GET' && M !== 'HEAD') return noExiste(res);
      const p = F.publica(m[1]);
      if (!p) return m[2] ? noExiste(res) : estatico(req, res, '/noesta.html');
      if (m[2] === 'logo') return logo(res, p.negocioId);
      if (m[2] === 'datos') { delete p.negocioId; return json(res, p); }
      const doc = `${p.factura.tipo === 'cotizacion' ? 'Cotización' : p.diseno.titulo} ${String(p.factura.numero).padStart(4, '0')} de ${p.negocio.nombre}`.replace(/[&<>"]/g, (x) => `&#${x.charCodeAt(0)};`);
      const html = Buffer.from(fs.readFileSync(path.join(PUB, 'cliente.html'), 'utf8').replace('<title>Documento</title>', () => `<title>${doc}</title>`)); // así sale bien en la vista previa de WhatsApp
      res.writeHead(200, { 'Content-Type': TIPOS['.html'], 'Cache-Control': 'no-cache', 'Content-Length': html.length }); return M === 'HEAD' ? res.end() : res.end(html);
    }
    if (!ruta.startsWith('/api/')) { if (!['GET', 'HEAD'].includes(M)) { res.writeHead(405); return res.end(); } return estatico(req, res, ruta); }
    const r = ruta.slice(5);
    if (r === 'salud') return json(res, { ok: true });
    if (M !== 'GET') {
      let h = ''; try { h = new URL(req.headers.origin).host; } catch { /* sin origen */ }
      if (req.headers.origin && h !== req.headers.host) throw new ErrorUsuario('Origen no permitido.', 403);
    }
    if (r === 'estado') return json(res, { configurado: hayUsuarios(), dentro: !!quien(req) });
    if (r === 'inicio' && M === 'POST') {
      frenar(req); const d = await cuerpo(req, 4096);
      if (hayUsuarios()) throw new ErrorUsuario('Aura Facturas ya tiene usuarios.', 409);
      if (codigoInicial && String(d.codigo || '').trim() !== codigoInicial) { fallo(req); throw new ErrorUsuario('El código de instalación no es correcto.', 403); }
      claveValida(d.clave); abrirSesion(res, await guardarUsuario(0, d, 1)); return json(res, {});
    }
    if (r === 'entrar' && M === 'POST') {
      frenar(req); const d = await cuerpo(req, 4096); const g = q('SELECT id,clave FROM usuarios WHERE usuario=? AND quitado=0').get(norm(d.usuario).slice(0, 40));
      // Con un usuario que no existe se tarda lo mismo, para no revelar cuáles hay.
      const bien = await coincide(String(d.clave || '').slice(0, 200), g?.clave || `${'0'.repeat(32)}:${'0'.repeat(128)}`);
      if (!g || !bien) { fallo(req); throw new ErrorUsuario('El usuario o la clave no es correcto.', 401); }
      intentos.delete(ipDe(req)); abrirSesion(res, g.id); return json(res, {});
    }
    const yo = quien(req);
    if (yo) renovar(req, res);
    if (!yo) throw new ErrorUsuario('Entra con tu usuario y tu clave.', 401);
    const soloAdmin = () => { if (!yo.admin) throw new ErrorUsuario('Eso solo lo puede hacer el administrador.', 403); };
    if (r === 'salir' && M === 'POST') { db.prepare('DELETE FROM sesiones WHERE id=?').run(sha(galleta(req))); res.setHeader('Set-Cookie', 'sesion=; Path=/; Max-Age=0'); return json(res, {}); }
    if (r === 'clave' && M === 'POST') {
      frenar(req); const d = await cuerpo(req, 4096);
      if (!(await coincide(String(d.actual || '').slice(0, 200), q('SELECT clave FROM usuarios WHERE id=?').get(yo.id).clave))) { fallo(req); throw new ErrorUsuario('La clave actual no es correcta.', 403); }
      q('UPDATE usuarios SET clave=? WHERE id=?').run(await cifrar(claveValida(d.nueva)), yo.id); q('DELETE FROM sesiones WHERE usuario_id=?').run(yo.id); abrirSesion(res, yo.id); return json(res, {});
    }
    if (r === 'copia' && M === 'GET') {
      soloAdmin();
      const tmp = path.join(os.tmpdir(), `copia-${crypto.randomBytes(6).toString('hex')}.db`);
      try {
        q('VACUUM INTO ?').run(tmp);
        const b = await fs.promises.readFile(tmp);
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': b.length, 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="aura-facturas-${new Date().toISOString().slice(0, 10)}.db"` });
        return res.end(b);
      } finally { fs.rmSync(tmp, { force: true }); }
    }
    m = /^borrador\/([\w-]+)$/.exec(r);
    if (m) {
      if (!REF.test(m[1])) throw new ErrorUsuario('No existe.', 404);
      if (M === 'GET') return json(res, F.borrador(m[1]));
      if (M === 'PUT') return json(res, F.guardarBorrador(m[1], await cuerpo(req), yo.id));
      if (M === 'DELETE') return json(res, F.borrarBorrador(m[1]));
    }

    m = /^([a-z]+)(?:\/(\d+))?(?:\/([a-z]+))?$/.exec(r);
    const id = m?.[2] ? +m[2] : 0;
    if (m && PRIVADO.has(m[1]) && !yo.finanzas) throw new ErrorUsuario('Esa parte es privada. El administrador puede darte permiso.', 403);
    switch (m && `${M} ${m[1]}${id ? '/#' : ''}${m[3] ? `/${m[3]}` : ''}`) {
      case 'GET datos': return json(res, { ...F.datos(), yo: { id: yo.id, nombre: yo.nombre, usuario: yo.usuario, admin: !!yo.admin, finanzas: !!yo.finanzas }, usuarios: yo.admin ? usuarios() : [] });
      case 'POST usuario': soloAdmin(); await guardarUsuario(0, await cuerpo(req)); return json(res, usuarios());
      case 'PUT usuario/#': { soloAdmin(); const d = await cuerpo(req); await guardarUsuario(id, d); if (d.clave && id !== yo.id) q('DELETE FROM sesiones WHERE usuario_id=?').run(id); return json(res, usuarios()); }
      case 'DELETE usuario/#':
        soloAdmin(); if (id === yo.id) throw new ErrorUsuario('No puedes quitarte a ti mismo.');
        q('UPDATE usuarios SET quitado=1 WHERE id=?').run(id); q('DELETE FROM sesiones WHERE usuario_id=?').run(id); return json(res, usuarios());
      case 'POST cliente': return json(res, F.guardarCliente(0, await cuerpo(req)));
      case 'PUT cliente/#': return json(res, F.guardarCliente(id, await cuerpo(req)));
      case 'DELETE cliente/#': return json(res, F.borrarCliente(id));
      case 'PUT diseno': return json(res, F.guardarDiseno(await cuerpo(req)));
      case 'PUT siguiente': return json(res, F.guardarSiguiente(await cuerpo(req)));
      case 'POST negocio': return json(res, F.guardarNegocio(0, await cuerpo(req)));
      case 'PUT negocio/#': return json(res, F.guardarNegocio(id, await cuerpo(req)));
      case 'DELETE negocio/#': return json(res, F.quitarNegocio(id, true));
      case 'POST negocio/#/recuperar': return json(res, F.quitarNegocio(id, false));
      case 'GET negocio/#/logo': return logo(res, id);
      case 'PUT negocio/#/logo': return json(res, F.ponerLogo(id, await crudo(req, 6 * 1024 * 1024), u.searchParams.get('ancho'), u.searchParams.get('alto')));
      case 'DELETE negocio/#/logo': return json(res, F.quitarLogo(id));
      case 'POST articulo': return json(res, F.guardarArticulo(0, await cuerpo(req), yo.id));
      case 'PUT articulo/#': return json(res, F.guardarArticulo(id, await cuerpo(req), yo.id));
      case 'DELETE articulo/#': return json(res, F.borrarArticulo(id));
      case 'GET facturas': return json(res, F.lista(Object.fromEntries(u.searchParams)));
      case 'POST factura': return json(res, F.crearFactura(await cuerpo(req), yo.id));
      case 'GET factura/#': return json(res, F.factura(id));
      case 'PUT factura/#': return json(res, F.cambiarFactura(id, await cuerpo(req), yo.id));
      case 'DELETE factura/#': return json(res, F.borrarFactura(id));
      case 'POST factura/#/anular': return json(res, F.anular(id, true, yo.id));
      case 'POST factura/#/recuperar': return json(res, F.anular(id, false, yo.id));
      case 'POST mensualidad': return json(res, F.guardarMensualidad(0, await cuerpo(req)));
      case 'PUT mensualidad/#': return json(res, F.guardarMensualidad(id, await cuerpo(req)));
      case 'DELETE mensualidad/#': return json(res, F.quitarMensualidad(id));
      case 'POST mensualidad/#/pausar': return json(res, F.pausarMensualidad(id, false));
      case 'POST mensualidad/#/reactivar': return json(res, F.pausarMensualidad(id, true));
      case 'POST mensualidad/#/adelanto': return json(res, F.adelantar(id, await cuerpo(req), yo.id));
      case 'POST factura/#/enviada': return json(res, F.enviada(id));
      case 'POST factura/#/cotizacion': return json(res, F.aCotizacion(id, yo.id));
      case 'POST factura/#/abono': return json(res, F.abonar(id, await cuerpo(req), yo.id));
      case 'POST factura/#/enlace': return json(res, F.enlace(id));

      case 'GET inicio': return json(res, R.inicio(yo));
      case 'GET cobrar': return json(res, R.cobrar(yo));
      case 'GET articulo/#': return json(res, { ...I.articulo(id), historial: I.historial(id) });
      case 'POST articulo/#/compra': { const d = await cuerpo(req); return json(res, I.comprar(id, d, yo.id)); }
      case 'POST articulo/#/conteo': return json(res, I.contar(id, await cuerpo(req), yo.id));
      case 'POST articulo/#/perdida': return json(res, I.perder(id, await cuerpo(req), yo.id));

      case 'GET dinero': return json(res, D.ver(u.searchParams.get('mes')));
      case 'POST dinero': return json(res, D.registrar(await cuerpo(req), yo.id));
      case 'DELETE dinero/#': return json(res, borrarDinero(id));
      case 'POST fijo': return json(res, D.guardarFijo(0, await cuerpo(req)));
      case 'PUT fijo/#': return json(res, D.guardarFijo(id, await cuerpo(req)));
      case 'DELETE fijo/#': return json(res, D.quitarFijo(id));
      case 'POST fijo/#/pago': return json(res, D.pagarFijo(id, await cuerpo(req), yo.id));
      case 'POST deuda': return json(res, D.guardarDeuda(0, await cuerpo(req), yo.id));
      case 'PUT deuda/#': return json(res, D.guardarDeuda(id, await cuerpo(req), yo.id));
      case 'DELETE deuda/#': return json(res, D.borrarDeuda(id));
      case 'POST deuda/#/pago': return json(res, D.pagarDeuda(id, await cuerpo(req), yo.id));
      case 'DELETE deudapago/#': return json(res, D.borrarPagoDeuda(id, borrarDinero));
      case 'POST guardado': return json(res, D.guardarPersona(0, await cuerpo(req)));
      case 'GET guardado/#': return json(res, D.persona(id));
      case 'PUT guardado/#': return json(res, D.guardarPersona(id, await cuerpo(req)));
      case 'DELETE guardado/#': return json(res, D.quitarPersona(id));
      case 'POST guardado/#/mover': return json(res, D.moverGuardado(id, await cuerpo(req), yo.id));
      case 'DELETE guardadomov/#': return json(res, D.borrarGuardado(id));

      case 'GET propiedades': return json(res, { lista: P.lista(), mes: P.mes() });
      case 'GET propiedad/#': return json(res, P.ver(id));
      case 'POST alquiler/#/cargo': return json(res, P.cargo(id, await cuerpo(req)));
      case 'DELETE cargo/#': return json(res, P.borrarCargo(id));
      case 'POST propiedad': return json(res, P.guardar(0, await cuerpo(req)));
      case 'PUT propiedad/#': return json(res, P.guardar(id, await cuerpo(req)));
      case 'DELETE propiedad/#': return json(res, P.quitar(id));
      case 'POST propiedad/#/alquilar': return json(res, P.alquilar(id, await cuerpo(req)));
      case 'PUT alquiler/#': return json(res, P.cambiar(id, await cuerpo(req)));
      case 'POST alquiler/#/pago': return json(res, P.pagar(id, await cuerpo(req), yo.id));
      case 'POST alquiler/#/terminar': return json(res, P.terminar(id));
      case 'POST alquiler/#/devolver': return json(res, P.devolver(id));
      case 'POST alquiler/#/perdonar': return json(res, P.perdonar(id));
      case 'GET rentapago/#': return json(res, P.recibo(id));
      case 'DELETE rentapago/#': return json(res, P.borrarPago(id, borrarDinero));

      case 'GET impresoras': return json(res, Maq.lista());
      case 'POST impresora': return json(res, Maq.guardar(0, await cuerpo(req)));
      case 'PUT impresora/#': return json(res, Maq.guardar(id, await cuerpo(req)));
      case 'DELETE impresora/#': return json(res, Maq.quitar(id));
      case 'GET impresora/#/historial': return json(res, Maq.historial(id));
      case 'POST impresora/#/contador': return json(res, Maq.contador(id, await cuerpo(req)));
      case 'POST impresora/#/arreglo': return json(res, Maq.arreglo(id, await cuerpo(req), yo.id));
      case 'POST impresora/#/cuidado': return json(res, Maq.agregarCuidado(id, await cuerpo(req)));
      case 'PUT cuidado/#': return json(res, Maq.guardarCuidado(id, await cuerpo(req)));
      case 'DELETE cuidado/#': return json(res, Maq.borrarCuidado(id));
      case 'POST cuidado/#/hecho': return json(res, Maq.hecho(id, await cuerpo(req), yo.id));

      case 'GET avisos': return json(res, { ...R.texto(yo), llave: Avisos.publica() });
      case 'POST aviso': return json(res, Avisos.poner(yo.id, (await cuerpo(req, 4096)).endpoint, `${proxy ? 'https' : 'http'}://${req.headers.host}`));
      case 'DELETE aviso': return json(res, Avisos.quitar(yo.id, (await cuerpo(req, 4096)).endpoint));
      case 'POST avisoprueba': return json(res, { enviados: await Avisos.tocar([yo.id]) });
      default: throw new ErrorUsuario('No existe.', 404);
    }
  }

  const server = http.createServer((req, res) => {
    atender(req, res).catch((e) => {
      const usuario = e instanceof ErrorUsuario;
      if (!usuario && !(e instanceof URIError)) console.error(e);
      if (res.headersSent) return res.destroy();
      return json(res, { error: usuario ? e.message : 'Algo falló en el servidor. Inténtalo otra vez.' }, usuario ? e.estado : e instanceof URIError ? 400 : 500);
    });
  });
  server.on('close', () => { clearInterval(reloj); if (db.isOpen) db.close(); });
  return { server, db, F };
}
module.exports = { crearServidor };

if (require.main === module) {
  const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  const puerto = +(process.env.PORT || 3500);
  crearServidor({ dir, codigoInicial: process.env.CODIGO_INICIAL || '', proxy: process.env.TRUST_PROXY === '1' })
    .server.listen(puerto, process.env.HOST || '127.0.0.1', () => console.log(`Aura Facturas en http://localhost:${puerto}`));
}
