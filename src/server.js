'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { abrir } = require('./db');
const { crear, ErrorUsuario } = require('./facturas');

const PUB = path.join(__dirname, '..', 'public');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
const DIAS = 90;

function crearServidor({ dir, codigoInicial = '', proxy = false } = {}) {
  const db = abrir(dir);
  const F = crear(db);

  // --- Acceso (una clave para los dos) ---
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
  const conSesion = (req) => { const g = galleta(req); return !!g && !!db.prepare('SELECT 1 FROM sesiones WHERE id=? AND vence>?').get(sha(g), Date.now()); };
  function abrirSesion(res) {
    const t = crypto.randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sesiones WHERE vence<?').run(Date.now());
    db.prepare('INSERT INTO sesiones VALUES(?,?)').run(sha(t), Date.now() + DIAS * 864e5);
    res.setHeader('Set-Cookie', `sesion=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DIAS * 86400}${proxy ? '; Secure' : ''}`);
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
      return estatico(req, res, '/cliente.html');
    }
    if (!ruta.startsWith('/api/')) { if (!['GET', 'HEAD'].includes(M)) { res.writeHead(405); return res.end(); } return estatico(req, res, ruta); }
    const r = ruta.slice(5);
    if (r === 'salud') return json(res, { ok: true });
    if (M !== 'GET') {
      let h = ''; try { h = new URL(req.headers.origin).host; } catch { /* sin origen */ }
      if (req.headers.origin && h !== req.headers.host) throw new ErrorUsuario('Origen no permitido.', 403);
    }
    if (r === 'estado') return json(res, { configurado: !!F.ajuste('clave'), dentro: conSesion(req) });
    if (r === 'inicio' && M === 'POST') {
      frenar(req); const d = await cuerpo(req, 4096);
      if (F.ajuste('clave')) throw new ErrorUsuario('Aura Facturas ya tiene clave.', 409);
      if (codigoInicial && String(d.codigo || '').trim() !== codigoInicial) { fallo(req); throw new ErrorUsuario('El código de instalación no es correcto.', 403); }
      const c = await cifrar(claveValida(d.clave));
      if (F.ajuste('clave')) throw new ErrorUsuario('Aura Facturas ya tiene clave.', 409);
      F.poner('clave', c); abrirSesion(res); return json(res, {});
    }
    if (r === 'entrar' && M === 'POST') {
      frenar(req); const d = await cuerpo(req, 4096); const g = F.ajuste('clave');
      if (!g || !(await coincide(String(d.clave || '').slice(0, 200), g))) { fallo(req); throw new ErrorUsuario('Esa clave no es correcta.', 401); }
      intentos.delete(ipDe(req)); abrirSesion(res); return json(res, {});
    }
    if (!conSesion(req)) throw new ErrorUsuario('Entra con tu clave.', 401);
    if (r === 'salir' && M === 'POST') { db.prepare('DELETE FROM sesiones WHERE id=?').run(sha(galleta(req))); res.setHeader('Set-Cookie', 'sesion=; Path=/; Max-Age=0'); return json(res, {}); }
    if (r === 'clave' && M === 'POST') {
      frenar(req); const d = await cuerpo(req, 4096);
      if (!(await coincide(String(d.actual || '').slice(0, 200), F.ajuste('clave')))) { fallo(req); throw new ErrorUsuario('La clave actual no es correcta.', 403); }
      F.poner('clave', await cifrar(claveValida(d.nueva))); db.exec('DELETE FROM sesiones'); abrirSesion(res); return json(res, {});
    }

    m = /^([a-z]+)(?:\/(\d+))?(?:\/([a-z]+))?$/.exec(r);
    const id = m?.[2] ? +m[2] : 0;
    switch (m && `${M} ${m[1]}${id ? '/#' : ''}${m[3] ? `/${m[3]}` : ''}`) {
      case 'GET datos': return json(res, F.datos());
      case 'PUT diseno': return json(res, F.guardarDiseno(await cuerpo(req)));
      case 'PUT siguiente': return json(res, F.guardarSiguiente((await cuerpo(req)).siguiente));
      case 'POST negocio': return json(res, F.guardarNegocio(0, await cuerpo(req)));
      case 'PUT negocio/#': return json(res, F.guardarNegocio(id, await cuerpo(req)));
      case 'DELETE negocio/#': return json(res, F.quitarNegocio(id, true));
      case 'POST negocio/#/recuperar': return json(res, F.quitarNegocio(id, false));
      case 'GET negocio/#/logo': return logo(res, id);
      case 'PUT negocio/#/logo': return json(res, F.ponerLogo(id, await crudo(req, 6 * 1024 * 1024), u.searchParams.get('ancho'), u.searchParams.get('alto')));
      case 'DELETE negocio/#/logo': return json(res, F.quitarLogo(id));
      case 'POST articulo': return json(res, F.guardarArticulo(0, await cuerpo(req)));
      case 'PUT articulo/#': return json(res, F.guardarArticulo(id, await cuerpo(req)));
      case 'DELETE articulo/#': return json(res, F.borrarArticulo(id));
      case 'GET facturas': return json(res, F.lista(Object.fromEntries(u.searchParams)));
      case 'POST factura': return json(res, F.crearFactura(await cuerpo(req)));
      case 'GET factura/#': return json(res, F.factura(id));
      case 'PUT factura/#': return json(res, F.cambiarFactura(id, await cuerpo(req)));
      case 'DELETE factura/#': return json(res, F.borrarFactura(id));
      case 'POST factura/#/anular': return json(res, F.anular(id, true));
      case 'POST factura/#/recuperar': return json(res, F.anular(id, false));
      case 'POST factura/#/abono': return json(res, F.abonar(id, await cuerpo(req)));
      case 'POST factura/#/enlace': return json(res, F.enlace(id));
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
  server.on('close', () => { if (db.isOpen) db.close(); });
  return { server, db, F };
}
module.exports = { crearServidor };

if (require.main === module) {
  const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
  const puerto = +(process.env.PORT || 3500);
  crearServidor({ dir, codigoInicial: process.env.CODIGO_INICIAL || '', proxy: process.env.TRUST_PROXY === '1' })
    .server.listen(puerto, process.env.HOST || '127.0.0.1', () => console.log(`Aura Facturas en http://localhost:${puerto}`));
}
