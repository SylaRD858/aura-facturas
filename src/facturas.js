'use strict';
const crypto = require('node:crypto');
const { tx, norm } = require('./db');
const { calcular, estado, completar, numero, telefono, dinero, masMeses, diaDeCobro, lineaMes, nombreMes, sinMes } = require('../public/hoja');

const REF = /^[\w-]{10,64}$/;
class ErrorUsuario extends Error { constructor(m, st = 400) { super(m); this.estado = st; } }
const mal = (m, st) => { throw new ErrorUsuario(m, st); };

const texto = (v, max, renglones = 1) => String(v ?? '').replace(/\r/g, '').split('\n').slice(0, renglones).join('\n').trim().slice(0, max);
const entero = (v, max = 1e12) => { const n = Math.round(Number(v)); return Number.isFinite(n) && Math.abs(n) <= max ? n : mal('Hay un monto que no es válido.'); };
const dia = (v) => (/^\d{4}-\d\d-\d\d$/.test(v || '') && !Number.isNaN(Date.parse(v)) ? v : '');
const dia_ = dia;
const uno = (v, ops) => (ops.includes(v) ? v : ops[0]);

const CAMPOS = { nombre: 80, lema: 120, rnc: 30, telefono: 80, correo: 100, direccion: 200, redes: 120 };
function datosNegocio(d) {
  const o = Object.fromEntries(Object.entries(CAMPOS).map(([k, n]) => [k, texto(d[k], n)]));
  o.telefono = telefono(o.telefono);
  o.pago = texto(d.pago, 600, 10);
  if (!o.nombre) mal('Escribe el nombre del negocio.');
  return o;
}
function datosDiseno(d) {
  const b = completar(d && typeof d === 'object' ? d : {});
  return {
    modelo: uno(b.modelo, ['clasica', 'franja', 'sencilla']), color: /^#[0-9a-f]{6}$/i.test(b.color) ? b.color.toLowerCase() : '#1f3f9e',
    letra: uno(b.letra, ['moderna', 'clasica', 'condensada', 'redonda']), logo: uno(b.logo, ['izquierda', 'centro', 'derecha']),
    logoAlto: Math.max(30, Math.min(160, Math.round(+b.logoAlto) || 80)), tabla: uno(b.tabla, ['cuadros', 'lineas', 'alterna']),
    titulo: texto(b.titulo, 30) || 'Factura', mensaje: texto(b.mensaje, 120), condiciones: texto(b.condiciones, 900, 15),
    ver: Object.fromEntries(Object.keys(completar().ver).map((k) => [k, !!b.ver[k]])),
  };
}
const TIPO = { factura: { la: 'la factura', esta: 'Esta factura', clave: 'siguiente' }, cotizacion: { la: 'la cotización', esta: 'Esta cotización', clave: 'siguiente_cotizacion' } };
const tipoDe = (t) => (t === 'cotizacion' ? 'cotizacion' : 'factura');
const CLIENTE = { nombre: 120, telefono: 40, rnc: 30, correo: 100, direccion: 200 };
const datosCliente = (c) => { const o = Object.fromEntries(Object.entries(CLIENTE).map(([k, n]) => [k, texto(c?.[k], n)])); o.telefono = telefono(o.telefono); return o; };
function datosFactura(d, tipo) {
  const lineas = (Array.isArray(d.lineas) ? d.lineas : []).slice(0, 300).map((l) => {
    const cant = Math.round(Number(l?.cant) * 1000) / 1000;
    if (!Number.isFinite(cant) || cant < 0 || cant > 1e7) mal('Hay una cantidad que no es válida.');
    return { nombre: texto(l.nombre, 300), detalle: texto(l.detalle, 1000, 20), cant, precio: entero(l.precio) };
  }).filter((l) => l.nombre || l.detalle || l.precio);
  if (!lineas.length) mal('Agrega al menos un artículo.');
  if (lineas.some((l) => !l.nombre)) mal('Hay un artículo sin nombre.');
  const des = d.descuento || {};
  const f = {
    fecha: dia(d.fecha) || mal('Pon la fecha.'), vence: dia(d.vence), lineas,
    cliente: datosCliente(d.cliente),
    descuento: des.tipo === 'pct' ? { tipo: 'pct', valor: Math.max(0, Math.min(100, Math.round(Number(des.valor) * 100) / 100 || 0)) } : { tipo: 'monto', valor: Math.max(0, entero(des.valor || 0)) },
    itbis: Math.max(0, Math.min(50, Number(d.itbis) || 0)), nota: texto(d.nota, 1000, 15),
  };
  const abono = tipo === 'cotizacion' ? 0 : Math.max(0, entero(d.abono || 0));
  const t = calcular({ ...f, abono });
  if (t.total < 0) mal('El total no puede quedar negativo.');
  if (abono > t.total) mal('El abono es mayor que el total.');
  return { f, abono, total: t.total };
}

const masDias = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

function crear(db, { hoy = () => new Date().toLocaleDateString('en-CA') } = {}) {
  const q = (s) => db.prepare(s);
  const ajuste = (k) => q('SELECT valor FROM ajustes WHERE clave=?').get(k)?.valor;
  const poner = (k, v) => q('INSERT INTO ajustes VALUES(?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor').run(k, String(v));
  const siguiente = (tipo) => +(ajuste(TIPO[tipo].clave) || 1);
  const numeros = () => ({ factura: siguiente('factura'), cotizacion: siguiente('cotizacion') });
  const general = () => datosDiseno(JSON.parse(ajuste('diseno') || '{}'));
  // La primera vez quedan puestos los negocios; teléfono, logo y lo demás se llenan en la app.
  if (!ajuste('iniciado')) {
    tx(db, () => {
      for (const [nombre, lema] of [['AuraArt', 'Impresión, manualidades y sellos'], ['Sombrero Activo', 'Video, transmisiones en vivo, sonido y pantallas'], ['Electricidad, paneles y cámaras', 'Instalaciones eléctricas, paneles solares y cámaras']]) {
        q('INSERT INTO negocios(datos) VALUES(?)').run(JSON.stringify(datosNegocio({ nombre, lema })));
      }
      poner('iniciado', 1);
    });
  }

  const verNegocio = (r) => ({
    id: r.id, ...JSON.parse(r.datos), diseno: r.diseno ? datosDiseno(JSON.parse(r.diseno)) : null, quitado: !!r.quitado,
    logo: r.logo_tipo ? { ancho: r.logo_ancho, alto: r.logo_alto, v: r.logo_v } : null,
  });
  const COLS = 'id,datos,diseno,quitado,logo_tipo,logo_ancho,logo_alto,logo_v';
  const negocio = (id) => { const r = q(`SELECT ${COLS} FROM negocios WHERE id=?`).get(+id || 0); return r ? verNegocio(r) : mal('Ese negocio no existe.', 404); };
  const fila = (id) => q('SELECT * FROM facturas WHERE id=?').get(+id || 0) || mal('Ese documento no existe.', 404);
  const nombreDe = (id) => (id ? q('SELECT nombre FROM usuarios WHERE id=?').get(id)?.nombre : '') || '';
  const enlazada = (r) => (r ? { id: r.id, numero: r.numero } : null);
  const facturaDe = (cot) => enlazada(q('SELECT id,numero FROM facturas WHERE origen=? AND anulada=0 ORDER BY id DESC').get(cot));
  const verFactura = (r) => {
    const o = { id: r.id, tipo: r.tipo, numero: r.numero, negocio: r.negocio_id, ...JSON.parse(r.datos), total: r.total, abono: r.abono, pagada: r.pagada || '', anulada: !!r.anulada, token: r.token, enviada: !!r.enviada, cambiada: r.cambiada };
    if (r.tipo === 'cotizacion') { o.facturada = facturaDe(r.id); return { ...o, estado: r.anulada ? 'anulada' : o.facturada ? 'facturada' : 'abierta' }; }
    return { ...o, origen: r.origen ? enlazada(q('SELECT id,numero FROM facturas WHERE id=?').get(r.origen)) : null, estado: estado(o) };
  };
  // Fecha en que quedó pagada completa; se borra si deja de estarlo.
  const anotarPago = (id) => q("UPDATE facturas SET pagada=CASE WHEN tipo='factura' AND total>0 AND abono>=total THEN COALESCE(pagada,?) END WHERE id=?").run(hoy(), id);
  const conQuien = (r) => ({ ...verFactura(r), creada: r.creada, creadaPor: nombreDe(r.creada_por), cambiadaPor: nombreDe(r.cambiada_por) });
  const VC = 'id,nombre,telefono,rnc,correo,direccion'; const VA = 'id,nombre,detalle,precio,negocio_id AS negocio,mensual';
  // Al guardar un documento, el cliente y los artículos nuevos quedan guardados también.
  function recordar(f, negocioId, antes = []) {
    const c = f.cliente; const k = norm(c.nombre);
    if (k) {
      const v = q(`SELECT ${VC} FROM clientes WHERE clave=?`).get(k);
      if (v) q('UPDATE clientes SET telefono=?,rnc=?,correo=?,direccion=? WHERE id=?').run(c.telefono || v.telefono, c.rnc || v.rnc, c.correo || v.correo, c.direccion || v.direccion, v.id);
      else q('INSERT INTO clientes(clave,nombre,telefono,rnc,correo,direccion) VALUES(?,?,?,?,?,?)').run(k, c.nombre, c.telefono, c.rnc, c.correo, c.direccion);
    }
    const hay = new Set([...q('SELECT nombre FROM articulos').all(), ...antes].map((x) => norm(x.nombre)));
    for (const l of f.lineas) { const n = norm(l.nombre); if (!hay.has(n) && !hay.has(norm(sinMes(l.nombre)))) { hay.add(n); q('INSERT INTO articulos(nombre,detalle,precio,negocio_id) VALUES(?,?,?,?)').run(l.nombre, l.detalle, Math.max(0, l.precio), negocioId); } }
  }
  const ahora = (antes = 0) => Math.max(Date.now(), antes + 1);
  const buscable = (num, f) => norm([numero(num), num, f.cliente.nombre, f.cliente.telefono, f.cliente.telefono.replace(/\D/g, ''), f.cliente.rnc, ...f.lineas.map((l) => l.nombre)].join(' '));

  function insertar({ tipo, ref, f, abono, total, n, u, origen = null }) {
    const num = siguiente(tipo); const t = ahora();
    const id = Number(q('INSERT INTO facturas(tipo,numero,ref,negocio_id,fecha,datos,buscar,total,abono,cambiada,creada,creada_por,cambiada_por,origen) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(tipo, num, ref, n, f.fecha, JSON.stringify(f), buscable(num, f), total, abono, t, t, u, u, origen).lastInsertRowid);
    poner(TIPO[tipo].clave, num + 1); anotarPago(id); return id;
  }

  // --- Servicios mensuales ---
  const VM = `SELECT m.*, c.nombre cliente, c.clave, a.nombre servicio, a.detalle, a.precio base FROM mensualidades m JOIN clientes c ON c.id=m.cliente_id JOIN articulos a ON a.id=m.articulo_id`;
  const precioDe = (m) => m.precio ?? m.base;
  function verMensualidades() {
    const debe = new Map();
    for (const r of q("SELECT datos,total-abono falta FROM facturas WHERE tipo='factura' AND anulada=0 AND abono<total").all()) { const k = norm(JSON.parse(r.datos).cliente.nombre); debe.set(k, (debe.get(k) || 0) + r.falta); }
    return q(`${VM} ORDER BY c.clave,m.id`).all().map((m) => {
      // Primer mes que tocaría facturar si no hubiera adelantos.
      let toca = hoy().slice(0, 7); if (diaDeCobro(toca, m.dia) <= hoy()) toca = masMeses(toca, 1);
      return { id: m.id, cliente: m.cliente, clienteId: m.cliente_id, articulo: m.articulo_id, servicio: m.servicio, negocio: m.negocio_id, precio: m.precio, cobra: precioDe(m), dia: m.dia, plazo: m.plazo, itbis: m.itbis, activa: !!m.activa,
        proximo: m.proximo, proxima: diaDeCobro(m.proximo, m.dia), adelantado: m.proximo > toca ? masMeses(m.proximo, -1) : '', debe: debe.get(m.clave) || 0 };
    });
  }
  const mensualidad = (id) => q(`${VM} WHERE m.id=?`).get(+id || 0) || mal('Ese servicio mensual ya no existe.', 404);
  const lineasDe = (m, desde, n) => Array.from({ length: n }, (_, i) => ({ nombre: lineaMes(m.servicio, masMeses(desde, i)), detalle: m.detalle, cant: 1, precio: precioDe(m) }));
  const mesesDe = (m, desde, n) => Array.from({ length: n }, (_, i) => ({ id: m.id, periodo: masMeses(desde, i), dia: m.dia }));
  // Crea las facturas que ya tocan. Si el servidor estuvo apagado, se pone al día con cada mes.
  function generar() {
    let hechas = 0;
    for (let vuelta = 0; vuelta < 60; vuelta++) {
      const tocan = q(`${VM} WHERE m.activa=1 ORDER BY m.id`).all().map((m) => ({ ...m, fecha: diaDeCobro(m.proximo, m.dia) })).filter((m) => m.fecha <= hoy()); if (!tocan.length) break;
      const grupos = new Map(); // los servicios del mismo cliente, negocio y día van en una sola factura
      for (const m of tocan) { const k = [m.cliente_id, m.negocio_id, m.fecha, m.itbis].join('|'); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(m); }
      for (const g of grupos.values()) {
        tx(db, () => {
          const plazos = g.map((m) => m.plazo).filter((x) => x !== null); const m0 = g[0];
          const f = { fecha: m0.fecha, vence: plazos.length ? masDias(m0.fecha, Math.min(...plazos)) : '', lineas: g.flatMap((m) => lineasDe(m, m.proximo, 1)), cliente: datosCliente(q(`SELECT ${VC} FROM clientes WHERE id=?`).get(m0.cliente_id)), descuento: { tipo: 'monto', valor: 0 }, itbis: m0.itbis, nota: '', mensual: g.flatMap((m) => mesesDe(m, m.proximo, 1)), sola: true };
          insertar({ tipo: 'factura', ref: crypto.randomUUID(), f, abono: 0, total: calcular(f).total, n: m0.negocio_id, u: null });
          for (const m of g) q('UPDATE mensualidades SET proximo=? WHERE id=?').run(masMeses(m.proximo, 1), m.id);
          hechas++;
        });
      }
    }
    return hechas;
  }
  // Al anular, los meses que todavía no han llegado vuelven a quedar por facturar; los que ya pasaron, no.
  function soltarMeses(r) {
    for (const x of porServicio(JSON.parse(r.datos).mensual)) {
      const m = q('SELECT proximo FROM mensualidades WHERE id=?').get(x.id); if (!m || m.proximo !== masMeses(x.meses.at(-1).periodo, 1)) continue;
      const futuro = x.meses.find((y) => diaDeCobro(y.periodo, y.dia) > hoy()); if (futuro) q('UPDATE mensualidades SET proximo=? WHERE id=?').run(futuro.periodo, x.id);
    }
  }
  function tomarMeses(r) {
    for (const x of JSON.parse(r.datos).mensual || []) {
      const o = q("SELECT f.numero FROM facturas f, json_each(f.datos,'$.mensual') j WHERE f.anulada=0 AND f.id<>? AND json_extract(j.value,'$.id')=? AND json_extract(j.value,'$.periodo')=?").get(r.id, x.id, x.periodo);
      if (o) mal(`${nombreMes(x.periodo)} ya se cobró en la factura ${numero(o.numero)}. Para recuperar esta, anula la otra.`, 409);
    }
    for (const x of porServicio(JSON.parse(r.datos).mensual)) {
      const m = q('SELECT proximo FROM mensualidades WHERE id=?').get(x.id); const fin = masMeses(x.meses.at(-1).periodo, 1); if (!m || m.proximo >= fin && !x.meses.some((y) => y.periodo >= m.proximo)) continue;
      q('UPDATE mensualidades SET proximo=? WHERE id=?').run(fin, x.id);
    }
  }
  const porServicio = (l = []) => [...new Set(l.map((x) => x.id))].map((id) => ({ id, meses: l.filter((x) => x.id === id) }));

  return {
    ErrorUsuario, generar, ajuste, poner, negocio,
    datos: () => ({
      negocios: q(`SELECT ${COLS} FROM negocios ORDER BY id`).all().map(verNegocio), articulos: q(`SELECT ${VA} FROM articulos ORDER BY nombre COLLATE NOCASE`).all(),
      clientes: q(`SELECT ${VC} FROM clientes ORDER BY clave`).all(), mensualidades: verMensualidades(), diseno: general(), siguiente: numeros(),
    }),
    guardarNegocio(id, d) {
      const datos = JSON.stringify(datosNegocio(d)); const dis = d.diseno ? JSON.stringify(datosDiseno(d.diseno)) : null;
      if (id) { negocio(id); q('UPDATE negocios SET datos=?,diseno=? WHERE id=?').run(datos, dis, +id); return negocio(id); }
      return negocio(q('INSERT INTO negocios(datos,diseno) VALUES(?,?)').run(datos, dis).lastInsertRowid);
    },
    quitarNegocio(id, quitado) {
      negocio(id);
      if (quitado && q('SELECT 1 FROM mensualidades WHERE negocio_id=?').get(+id)) mal('Este negocio tiene clientes con servicios mensuales. Quítalos o cámbialos primero.');
      // Con facturas hechas se guarda oculto, para que esas facturas se puedan volver a imprimir.
      if (quitado && !q('SELECT 1 FROM facturas WHERE negocio_id=?').get(+id)) {
        tx(db, () => { q('UPDATE articulos SET negocio_id=NULL WHERE negocio_id=?').run(+id); q('DELETE FROM negocios WHERE id=?').run(+id); });
        return { borrado: true };
      }
      q('UPDATE negocios SET quitado=? WHERE id=?').run(quitado ? 1 : 0, +id);
      return { borrado: false };
    },
    ponerLogo(id, datos, ancho, alto) {
      negocio(id);
      const tipo = datos.length > 8 && datos.readUInt32BE(0) === 0x89504e47 ? 'image/png' : datos[0] === 0xff && datos[1] === 0xd8 ? 'image/jpeg' : mal('El logo debe ser una imagen PNG o JPG.');
      ancho = Math.round(+ancho); alto = Math.round(+alto);
      if (!(ancho > 0 && alto > 0 && ancho <= 4000 && alto <= 4000)) mal('El logo no tiene un tamaño válido.');
      q('UPDATE negocios SET logo=?,logo_tipo=?,logo_ancho=?,logo_alto=?,logo_v=logo_v+1 WHERE id=?').run(datos, tipo, ancho, alto, +id);
      return negocio(id);
    },
    quitarLogo(id) { negocio(id); q('UPDATE negocios SET logo=NULL,logo_tipo=NULL WHERE id=?').run(+id); return negocio(id); },
    logo: (id) => q('SELECT logo,logo_tipo AS tipo FROM negocios WHERE id=? AND logo_tipo IS NOT NULL').get(+id || 0),
    guardarDiseno(d) { poner('diseno', JSON.stringify(datosDiseno(d))); return general(); },
    guardarSiguiente(d) {
      const tipo = tipoDe(d.tipo); const n = Math.round(+d.siguiente); if (!(n >= 1 && n < 1e9)) mal('Escribe un número desde 1.');
      const max = q('SELECT MAX(numero) m FROM facturas WHERE tipo=?').get(tipo).m || 0;
      if (n <= max) mal(`Ya hiciste ${TIPO[tipo].la} ${numero(max)}. El próximo número tiene que ser mayor.`);
      poner(TIPO[tipo].clave, n); return numeros();
    },
    guardarCliente(id, d) {
      const c = datosCliente(d); const k = norm(c.nombre) || mal('Escribe el nombre del cliente.');
      const otro = q('SELECT id FROM clientes WHERE clave=?').get(k); if (otro && otro.id !== +id) mal('Ya tienes un cliente con ese nombre.');
      const v = [k, c.nombre, c.telefono, c.rnc, c.correo, c.direccion];
      if (id) { if (!q('UPDATE clientes SET clave=?,nombre=?,telefono=?,rnc=?,correo=?,direccion=? WHERE id=?').run(...v, +id).changes) mal('Ese cliente ya no existe.', 404); } else id = q('INSERT INTO clientes(clave,nombre,telefono,rnc,correo,direccion) VALUES(?,?,?,?,?,?)').run(...v).lastInsertRowid;
      return q(`SELECT ${VC} FROM clientes WHERE id=?`).get(Number(id));
    },
    borrarCliente(id) { if (q('SELECT 1 FROM mensualidades WHERE cliente_id=?').get(+id)) mal('Este cliente tiene un servicio mensual. Quítaselo primero en Mensualidades.'); q('DELETE FROM clientes WHERE id=?').run(+id); return {}; },
    // Lo que se está escribiendo: se guarda solo y se puede seguir desde cualquier equipo.
    guardarBorrador(ref, d, u) {
      const { ref: _r, ...x } = d; const t = JSON.stringify(x); if (t.length > 400000 || !Array.isArray(d.lineas)) mal('Datos inválidos.');
      if (q('SELECT 1 FROM facturas WHERE ref=?').get(ref)) return { terminado: true };
      q('INSERT INTO borradores VALUES(?,?,?,?,?) ON CONFLICT(ref) DO UPDATE SET tipo=excluded.tipo,datos=excluded.datos,usuario_id=excluded.usuario_id,cambiada=excluded.cambiada').run(ref, tipoDe(d.tipo), t, u || null, Date.now());
      return {};
    },
    borrador(ref) { const r = q('SELECT * FROM borradores WHERE ref=?').get(ref); return r ? { ...JSON.parse(r.datos), ref, tipo: r.tipo } : mal('Eso ya se guardó o se borró en otro equipo.', 404); },
    borrarBorrador(ref) { q('DELETE FROM borradores WHERE ref=?').run(ref); return {}; },
    guardarArticulo(id, d) {
      const nombre = texto(d.nombre, 300) || mal('Escribe el nombre del artículo.');
      const v = [nombre, texto(d.detalle, 1000, 20), Math.max(0, entero(d.precio || 0)), d.negocio ? negocio(d.negocio).id : null, d.mensual ? 1 : 0];
      if (id) { if (!q('UPDATE articulos SET nombre=?,detalle=?,precio=?,negocio_id=?,mensual=? WHERE id=?').run(...v, +id).changes) mal('Ese artículo ya no existe.', 404); } else id = q('INSERT INTO articulos(nombre,detalle,precio,negocio_id,mensual) VALUES(?,?,?,?,?)').run(...v).lastInsertRowid;
      return q(`SELECT ${VA} FROM articulos WHERE id=?`).get(+Number(id));
    },
    borrarArticulo(id) { const n = q('SELECT COUNT(*) n FROM mensualidades WHERE articulo_id=?').get(+id).n; if (n) mal(`Este servicio se le cobra cada mes a ${n} ${n === 1 ? 'cliente' : 'clientes'}. Quítaselo primero en Mensualidades.`); q('DELETE FROM articulos WHERE id=?').run(+id); return {}; },

    lista({ tipo, q: busca = '', negocio: neg, estado: est, desde = 0 }) {
      tipo = tipoDe(tipo); const w = ['tipo=?']; const a = [tipo];
      for (const p of norm(busca).split(/\s+/).filter(Boolean)) { w.push("buscar LIKE ? ESCAPE '\\'"); a.push(`%${p.replace(/[\\%_]/g, '\\$&')}%`); }
      if (+neg) { w.push('negocio_id=?'); a.push(+neg); }
      const E = { pendientes: 'anulada=0 AND (abono<total OR total=0)', pagadas: 'anulada=0 AND abono>=total AND total>0', anuladas: 'anulada=1',
        abiertas: 'anulada=0 AND NOT EXISTS(SELECT 1 FROM facturas x WHERE x.origen=facturas.id AND x.anulada=0)', facturadas: 'anulada=0 AND EXISTS(SELECT 1 FROM facturas x WHERE x.origen=facturas.id AND x.anulada=0)' }[est];
      if (E) w.push(E);
      const W = `WHERE ${w.join(' AND ')}`;
      const s = q(`SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN anulada=0 THEN total END),0) total, COALESCE(SUM(CASE WHEN anulada=0 THEN total-abono END),0) falta FROM facturas ${W}`).get(...a);
      const borradores = +desde || w.length > 1 ? [] : q('SELECT * FROM borradores WHERE tipo=? ORDER BY cambiada DESC').all(tipo).map((r) => {
        const d = JSON.parse(r.datos); const l = d.lineas.filter((x) => x && (x.nombre || x.precio));
        return { ref: r.ref, negocio: d.negocio, cliente: String(d.cliente?.nombre || ''), primero: String(l[0]?.nombre || ''), total: calcular(d).total, quien: nombreDe(r.usuario_id), cambiada: r.cambiada };
      });
      const porEnviar = +desde || w.length > 1 || tipo !== 'factura' ? [] : q(`SELECT * FROM facturas WHERE tipo='factura' AND anulada=0 AND enviada IS NULL AND json_extract(datos,'$.mensual') IS NOT NULL ORDER BY numero DESC LIMIT 100`).all().map((r) => { const f = verFactura(r); return { id: f.id, numero: f.numero, negocio: f.negocio, cliente: f.cliente.nombre, primero: f.lineas.map((l) => l.nombre).join(', '), total: f.total, estado: f.estado, vence: f.vence }; });
      return { ...s, borradores, porEnviar, facturas: q(`SELECT * FROM facturas ${W} ORDER BY numero DESC LIMIT 50 OFFSET ?`).all(...a, Math.max(0, +desde || 0)).map((r) => { const f = verFactura(r); return { id: f.id, numero: f.numero, negocio: f.negocio, fecha: f.fecha, vence: f.vence, cliente: f.cliente.nombre, primero: f.lineas[0].nombre, total: f.total, abono: f.abono, estado: f.estado }; }) };
    },
    factura: (id) => conQuien(fila(id)),
    crearFactura(d, u = null) {
      const ref = REF.test(d.ref || '') ? d.ref : crypto.randomUUID(); const tipo = tipoDe(d.tipo);
      const { f, abono, total } = datosFactura(d, tipo);
      return tx(db, () => {
        const ya = q('SELECT * FROM facturas WHERE ref=?').get(ref); // el mismo guardado enviado dos veces
        if (ya) return verFactura(ya);
        const n = negocio(d.negocio); if (n.quitado) mal('Ese negocio está quitado. Elige otro.');
        let origen = null;
        if (tipo === 'factura' && d.origen) {
          const o = q("SELECT id,numero,anulada FROM facturas WHERE id=? AND tipo='cotizacion'").get(+d.origen);
          if (o) { const h = facturaDe(o.id); if (h) mal(`La cotización ${numero(o.numero)} ya se hizo factura: es la ${numero(h.numero)}.`, 409); if (o.anulada) mal('Esa cotización está anulada.'); origen = o.id; }
        }
        const id = insertar({ tipo, ref, f, abono, total, n: n.id, u, origen });
        q('DELETE FROM borradores WHERE ref=?').run(ref); recordar(f, n.id);
        return verFactura(fila(id));
      });
    },
    cambiarFactura(id, d, u = null) {
      return tx(db, () => {
        const r = fila(id); const { f, abono, total } = datosFactura(d, r.tipo); const { esta } = TIPO[r.tipo];
        if (r.anulada) mal(`${esta} está anulada. Recupérala antes de cambiarla.`);
        if (+d.cambiada !== r.cambiada) mal(`${esta} se cambió en otro equipo. Ábrela otra vez para ver lo último.`, 409);
        const n = negocio(d.negocio).id; const antes = JSON.parse(r.datos); if (antes.mensual) Object.assign(f, { mensual: antes.mensual, sola: antes.sola });
        q('UPDATE facturas SET negocio_id=?,fecha=?,datos=?,buscar=?,total=?,abono=?,cambiada=?,cambiada_por=? WHERE id=?').run(n, f.fecha, JSON.stringify(f), buscable(r.numero, f), total, abono, ahora(r.cambiada), u, r.id);
        recordar(f, n, JSON.parse(r.datos).lineas); anotarPago(r.id);
        return verFactura(fila(id));
      });
    },
    abonar(id, d, u = null) {
      return tx(db, () => {
        const r = fila(id); if (r.tipo !== 'factura') mal('Los pagos van en la factura.'); if (r.anulada) mal('Esta factura está anulada.');
        const abono = Math.max(0, entero(d.abono)); if (abono > r.total) mal('El pago es mayor que el total de la factura.');
        if (+d.cambiada !== r.cambiada) mal('Esta factura se cambió en otro equipo. Ábrela otra vez para ver lo último.', 409);
        q('UPDATE facturas SET abono=?,cambiada=?,cambiada_por=? WHERE id=?').run(abono, ahora(r.cambiada), u, r.id); anotarPago(r.id); return verFactura(fila(id));
      });
    },
    // Para cuando se hizo factura y era cotización.
    aCotizacion(id, u = null) {
      return tx(db, () => {
        const r = fila(id); if (r.tipo !== 'factura') mal('Ya es una cotización.'); if (r.anulada) mal('Esta factura está anulada.');
        if (r.abono > 0) mal('Esta factura ya tiene pagos. Corrige lo pagado primero.'); if (JSON.parse(r.datos).mensual) mal('Esta factura es de un servicio mensual.'); if (r.origen) mal('Esta factura salió de una cotización. Si no va, anúlala.');
        const num = siguiente('cotizacion'); const f = JSON.parse(r.datos);
        f.vence ||= new Date(Date.parse(`${f.fecha}T12:00:00Z`) + 15 * 864e5).toISOString().slice(0, 10);
        q("UPDATE facturas SET tipo='cotizacion',numero=?,datos=?,buscar=?,cambiada=?,cambiada_por=? WHERE id=?").run(num, JSON.stringify(f), buscable(num, f), ahora(r.cambiada), u, r.id);
        poner(TIPO.cotizacion.clave, num + 1); if (siguiente('factura') === r.numero + 1) poner(TIPO.factura.clave, r.numero);
        return verFactura(fila(id));
      });
    },
    guardarMensualidad(id, d) {
      const art = q('SELECT id,mensual FROM articulos WHERE id=?').get(+d.articulo || 0) || mal('Elige el servicio.');
      const n = negocio(d.negocio); if (n.quitado) mal('Ese negocio está quitado. Elige otro.');
      const precio = d.precio === null || d.precio === '' || d.precio === undefined ? null : entero(d.precio); if (precio !== null && precio <= 0) mal('El precio tiene que ser mayor que cero.');
      if (precio === null && !q('SELECT precio FROM articulos WHERE id=?').get(art.id).precio) mal('Ese servicio no tiene precio. Escribe cuánto le cobras.');
      const plazo = d.plazo === null || d.plazo === '' || d.plazo === undefined ? null : Math.round(+d.plazo); if (plazo !== null && !(plazo >= 0 && plazo <= 90)) mal('Los días para pagar van de 0 a 90.');
      const itbis = Math.max(0, Math.min(50, Number(d.itbis) || 0));
      const nuevo = tx(db, () => {
        if (!art.mensual) q('UPDATE articulos SET mensual=1 WHERE id=?').run(art.id);
        if (id) {
          const m = mensualidad(id); const dia = Math.round(+d.dia); if (!(dia >= 1 && dia <= 31)) mal('El día de cobro va de 1 a 31.');
          q('UPDATE mensualidades SET articulo_id=?,negocio_id=?,precio=?,plazo=?,itbis=?,dia=? WHERE id=?').run(art.id, n.id, precio, plazo, itbis, dia, m.id); return m.id;
        }
        const desde = dia_(d.desde) || mal('Pon la fecha de la primera factura.'); if (desde.slice(0, 7) < hoy().slice(0, 7)) mal('La primera factura no puede ser de un mes pasado.'); if (desde > masDias(hoy(), 400)) mal('Esa fecha está muy lejos.');
        const k = norm(texto(d.cliente, 120)) || mal('Escribe el cliente.');
        const c = q('SELECT id FROM clientes WHERE clave=?').get(k)?.id || Number(q('INSERT INTO clientes(clave,nombre) VALUES(?,?)').run(k, texto(d.cliente, 120)).lastInsertRowid);
        if (d.telefono) q("UPDATE clientes SET telefono=? WHERE id=? AND telefono=''").run(telefono(texto(d.telefono, 40)), c);
        if (q('SELECT 1 FROM mensualidades WHERE cliente_id=? AND articulo_id=?').get(c, art.id)) mal('Ese cliente ya tiene este servicio mensual.');
        return Number(q('INSERT INTO mensualidades(cliente_id,articulo_id,negocio_id,precio,dia,proximo,plazo,itbis) VALUES(?,?,?,?,?,?,?,?)').run(c, art.id, n.id, precio, +desde.slice(8), desde.slice(0, 7), plazo, itbis).lastInsertRowid);
      });
      return { id: nuevo, hechas: generar() };
    },
    pausarMensualidad(id, activa) {
      const m = mensualidad(id); let p = m.proximo;
      if (activa) while (diaDeCobro(p, m.dia) < hoy()) p = masMeses(p, 1); // los meses en pausa no se cobran
      q('UPDATE mensualidades SET activa=?,proximo=? WHERE id=?').run(activa ? 1 : 0, p, m.id); return { hechas: generar() };
    },
    quitarMensualidad(id) { mensualidad(id); q('DELETE FROM mensualidades WHERE id=?').run(+id); return {}; },
    // El cliente paga meses que no han llegado: sale una factura con esos meses y ya no se vuelven a cobrar.
    adelantar(id, d, u = null) {
      generar();
      return tx(db, () => {
        const m = mensualidad(id); if (d.proximo && d.proximo !== m.proximo) mal('Este servicio cambió en otro equipo. Ábrelo otra vez.', 409);
        const n = Math.round(+d.meses); if (!(n >= 1 && n <= 24)) mal('Elige de 1 a 24 meses.');
        const ultimo = masMeses(m.proximo, n - 1);
        const f = { fecha: hoy(), vence: '', lineas: lineasDe(m, m.proximo, n), cliente: datosCliente(q(`SELECT ${VC} FROM clientes WHERE id=?`).get(m.cliente_id)), descuento: { tipo: 'monto', valor: 0 }, itbis: m.itbis, nota: '', mensual: mesesDe(m, m.proximo, n) };
        const { total } = calcular(f); const abono = entero(d.abono); if (abono <= 0) mal('Escribe cuánto pagó.'); if (abono > total) mal(`Esos meses suman ${dinero(total)}. Si pagó más, elige más meses.`);
        if (abono < total) f.vence = diaDeCobro(ultimo, m.dia);
        q('UPDATE mensualidades SET proximo=? WHERE id=?').run(masMeses(ultimo, 1), m.id);
        return verFactura(fila(insertar({ tipo: 'factura', ref: crypto.randomUUID(), f, abono, total, n: m.negocio_id, u })));
      });
    },
    enviada(id) { fila(id); q('UPDATE facturas SET enviada=? WHERE id=?').run(Date.now(), +id); return {}; },
    anular(id, si, u = null) {
      return tx(db, () => {
        const r = fila(id);
        if (!si && r.origen) { const h = facturaDe(r.origen); if (h && h.id !== r.id) mal(`Su cotización ya tiene otra factura: la ${numero(h.numero)}.`, 409); }
        if (!!r.anulada !== !!si) { if (si) soltarMeses(r); else tomarMeses(r); }
        q('UPDATE facturas SET anulada=?,cambiada=?,cambiada_por=? WHERE id=?').run(si ? 1 : 0, ahora(r.cambiada), u, r.id); return verFactura(fila(id));
      });
    },
    borrarFactura(id) {
      return tx(db, () => {
        const r = fila(id); if (!r.anulada) mal('Primero hay que anularla.');
        q('DELETE FROM facturas WHERE id=?').run(r.id);
        q('UPDATE facturas SET origen=NULL WHERE origen=?').run(r.id);
        if (siguiente(r.tipo) === r.numero + 1) poner(TIPO[r.tipo].clave, r.numero); // era la última: el número se vuelve a usar
        return { siguiente: numeros() };
      });
    },
    enlace(id) {
      const r = fila(id); const token = r.token || crypto.randomBytes(15).toString('base64url');
      if (!r.token) q('UPDATE facturas SET token=? WHERE id=?').run(token, r.id);
      return { token };
    },
    publica(token) {
      const r = q('SELECT * FROM facturas WHERE token=?').get(token); if (!r) return null;
      const f = verFactura(r); const n = negocio(f.negocio);
      const { id, token: _t, cambiada, negocio: _n, origen: _o, facturada: _f, estado: _e, enviada: _v, mensual: _m, sola: _s, ...resto } = f; const { id: _i, quitado, diseno, ...neg } = n;
      return { factura: resto, negocio: neg, diseno: diseno || general(), negocioId: n.id };
    },
  };
}
module.exports = { crear, ErrorUsuario, REF };
