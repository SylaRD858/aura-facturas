'use strict';
const crypto = require('node:crypto');
const { tx, norm } = require('./db');
const { calcular, estado, completar, numero } = require('../public/hoja');

class ErrorUsuario extends Error { constructor(m, st = 400) { super(m); this.estado = st; } }
const mal = (m, st) => { throw new ErrorUsuario(m, st); };

const texto = (v, max, renglones = 1) => String(v ?? '').replace(/\r/g, '').split('\n').slice(0, renglones).join('\n').trim().slice(0, max);
const entero = (v, max = 1e12) => { const n = Math.round(Number(v)); return Number.isFinite(n) && Math.abs(n) <= max ? n : mal('Hay un monto que no es válido.'); };
const dia = (v) => (/^\d{4}-\d\d-\d\d$/.test(v || '') && !Number.isNaN(Date.parse(v)) ? v : '');
const uno = (v, ops) => (ops.includes(v) ? v : ops[0]);

const CAMPOS = { nombre: 80, lema: 120, rnc: 30, telefono: 80, correo: 100, direccion: 200, redes: 120 };
function datosNegocio(d) {
  const o = Object.fromEntries(Object.entries(CAMPOS).map(([k, n]) => [k, texto(d[k], n)]));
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
function datosFactura(d) {
  const lineas = (Array.isArray(d.lineas) ? d.lineas : []).slice(0, 300).map((l) => {
    const cant = Math.round(Number(l?.cant) * 1000) / 1000;
    if (!Number.isFinite(cant) || cant < 0 || cant > 1e7) mal('Hay una cantidad que no es válida.');
    return { nombre: texto(l.nombre, 300), detalle: texto(l.detalle, 1000, 20), cant, precio: entero(l.precio) };
  }).filter((l) => l.nombre || l.detalle || l.precio);
  if (!lineas.length) mal('Agrega al menos un artículo.');
  if (lineas.some((l) => !l.nombre)) mal('Hay un artículo sin nombre.');
  const c = d.cliente || {}; const des = d.descuento || {};
  const f = {
    fecha: dia(d.fecha) || mal('Pon la fecha de la factura.'), vence: dia(d.vence), lineas,
    cliente: { nombre: texto(c.nombre, 120), telefono: texto(c.telefono, 40), rnc: texto(c.rnc, 30), correo: texto(c.correo, 100), direccion: texto(c.direccion, 200) },
    descuento: des.tipo === 'pct' ? { tipo: 'pct', valor: Math.max(0, Math.min(100, Math.round(Number(des.valor) * 100) / 100 || 0)) } : { tipo: 'monto', valor: Math.max(0, entero(des.valor || 0)) },
    itbis: Math.max(0, Math.min(50, Number(d.itbis) || 0)), nota: texto(d.nota, 1000, 15),
  };
  const abono = Math.max(0, entero(d.abono || 0));
  const t = calcular({ ...f, abono });
  if (t.total < 0) mal('El total no puede quedar negativo.');
  if (abono > t.total) mal('El abono es mayor que el total.');
  return { f, abono, total: t.total };
}

function crear(db) {
  const q = (s) => db.prepare(s);
  const ajuste = (k) => q('SELECT valor FROM ajustes WHERE clave=?').get(k)?.valor;
  const poner = (k, v) => q('INSERT INTO ajustes VALUES(?,?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor').run(k, String(v));
  const siguiente = () => +(ajuste('siguiente') || 1);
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
  const fila = (id) => q('SELECT * FROM facturas WHERE id=?').get(+id || 0) || mal('Esa factura no existe.', 404);
  const verFactura = (r) => {
    const o = { id: r.id, numero: r.numero, negocio: r.negocio_id, ...JSON.parse(r.datos), total: r.total, abono: r.abono, anulada: !!r.anulada, token: r.token, cambiada: r.cambiada };
    return { ...o, estado: estado(o) };
  };
  const ahora = (antes = 0) => Math.max(Date.now(), antes + 1);
  const buscable = (num, f) => norm([numero(num), num, f.cliente.nombre, f.cliente.telefono, f.cliente.telefono.replace(/\D/g, ''), f.cliente.rnc, ...f.lineas.map((l) => l.nombre)].join(' '));

  return {
    ErrorUsuario, ajuste, poner, negocio,
    datos() {
      // Los clientes salen de las facturas hechas; se queda la información más reciente de cada uno.
      const clientes = new Map();
      for (const r of q("SELECT datos FROM facturas WHERE anulada=0 ORDER BY cambiada DESC LIMIT 3000").all()) {
        const c = JSON.parse(r.datos).cliente; const k = norm(c.nombre);
        if (k && !clientes.has(k)) clientes.set(k, c);
      }
      return {
        negocios: q(`SELECT ${COLS} FROM negocios ORDER BY id`).all().map(verNegocio), articulos: q('SELECT id,nombre,detalle,precio,negocio_id AS negocio FROM articulos ORDER BY nombre COLLATE NOCASE').all(),
        clientes: [...clientes.values()].slice(0, 1000), diseno: general(), siguiente: siguiente(),
      };
    },
    guardarNegocio(id, d) {
      const datos = JSON.stringify(datosNegocio(d)); const dis = d.diseno ? JSON.stringify(datosDiseno(d.diseno)) : null;
      if (id) { negocio(id); q('UPDATE negocios SET datos=?,diseno=? WHERE id=?').run(datos, dis, +id); return negocio(id); }
      return negocio(q('INSERT INTO negocios(datos,diseno) VALUES(?,?)').run(datos, dis).lastInsertRowid);
    },
    quitarNegocio(id, quitado) {
      negocio(id);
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
    guardarSiguiente(n) {
      n = Math.round(+n); if (!(n >= 1 && n < 1e9)) mal('Escribe un número desde 1.');
      const max = q('SELECT MAX(numero) m FROM facturas').get().m || 0;
      if (n <= max) mal(`Ya hiciste la factura ${numero(max)}. El próximo número tiene que ser mayor.`);
      poner('siguiente', n); return { siguiente: n };
    },
    guardarArticulo(id, d) {
      const nombre = texto(d.nombre, 300) || mal('Escribe el nombre del artículo.');
      const v = [nombre, texto(d.detalle, 1000, 20), Math.max(0, entero(d.precio || 0)), d.negocio ? negocio(d.negocio).id : null];
      if (id) { if (!q('UPDATE articulos SET nombre=?,detalle=?,precio=?,negocio_id=? WHERE id=?').run(...v, +id).changes) mal('Ese artículo ya no existe.', 404); } else id = q('INSERT INTO articulos(nombre,detalle,precio,negocio_id) VALUES(?,?,?,?)').run(...v).lastInsertRowid;
      return q('SELECT id,nombre,detalle,precio,negocio_id AS negocio FROM articulos WHERE id=?').get(+Number(id));
    },
    borrarArticulo(id) { q('DELETE FROM articulos WHERE id=?').run(+id); return {}; },

    lista({ q: busca = '', negocio: neg, estado: est, desde = 0 }) {
      const w = []; const a = [];
      for (const p of norm(busca).split(/\s+/).filter(Boolean)) { w.push("buscar LIKE ? ESCAPE '\\'"); a.push(`%${p.replace(/[\\%_]/g, '\\$&')}%`); }
      if (+neg) { w.push('negocio_id=?'); a.push(+neg); }
      const E = { pendientes: 'anulada=0 AND (abono<total OR total=0)', pagadas: 'anulada=0 AND abono>=total AND total>0', anuladas: 'anulada=1' }[est];
      if (E) w.push(E);
      const W = w.length ? `WHERE ${w.join(' AND ')}` : '';
      const s = q(`SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN anulada=0 THEN total END),0) total, COALESCE(SUM(CASE WHEN anulada=0 THEN total-abono END),0) falta FROM facturas ${W}`).get(...a);
      return { ...s, facturas: q(`SELECT * FROM facturas ${W} ORDER BY numero DESC LIMIT 50 OFFSET ?`).all(...a, Math.max(0, +desde || 0)).map((r) => { const f = verFactura(r); return { id: f.id, numero: f.numero, negocio: f.negocio, fecha: f.fecha, cliente: f.cliente.nombre, primero: f.lineas[0].nombre, total: f.total, abono: f.abono, estado: f.estado }; }) };
    },
    factura: (id) => verFactura(fila(id)),
    crearFactura(d) {
      const ref = /^[\w-]{10,64}$/.test(d.ref || '') ? d.ref : crypto.randomUUID();
      const { f, abono, total } = datosFactura(d);
      return tx(db, () => {
        const ya = q('SELECT * FROM facturas WHERE ref=?').get(ref); // el mismo guardado enviado dos veces
        if (ya) return verFactura(ya);
        const n = negocio(d.negocio); if (n.quitado) mal('Ese negocio está quitado. Elige otro.');
        const num = siguiente();
        const r = q('INSERT INTO facturas(numero,ref,negocio_id,fecha,datos,buscar,total,abono,cambiada) VALUES(?,?,?,?,?,?,?,?,?)').run(num, ref, n.id, f.fecha, JSON.stringify(f), buscable(num, f), total, abono, ahora());
        poner('siguiente', num + 1);
        return verFactura(fila(Number(r.lastInsertRowid)));
      });
    },
    cambiarFactura(id, d) {
      const { f, abono, total } = datosFactura(d);
      return tx(db, () => {
        const r = fila(id);
        if (r.anulada) mal('Esta factura está anulada. Recupérala antes de cambiarla.');
        if (+d.cambiada !== r.cambiada) mal('Esta factura se cambió en otro equipo. Ábrela otra vez para ver lo último.', 409);
        q('UPDATE facturas SET negocio_id=?,fecha=?,datos=?,buscar=?,total=?,abono=?,cambiada=? WHERE id=?').run(negocio(d.negocio).id, f.fecha, JSON.stringify(f), buscable(r.numero, f), total, abono, ahora(r.cambiada), r.id);
        return verFactura(fila(id));
      });
    },
    abonar(id, d) {
      return tx(db, () => {
        const r = fila(id); if (r.anulada) mal('Esta factura está anulada.');
        const abono = Math.max(0, entero(d.abono)); if (abono > r.total) mal('El pago es mayor que el total de la factura.');
        if (+d.cambiada !== r.cambiada) mal('Esta factura se cambió en otro equipo. Ábrela otra vez para ver lo último.', 409);
        q('UPDATE facturas SET abono=?,cambiada=? WHERE id=?').run(abono, ahora(r.cambiada), r.id); return verFactura(fila(id));
      });
    },
    anular(id, si) { const r = fila(id); q('UPDATE facturas SET anulada=?,cambiada=? WHERE id=?').run(si ? 1 : 0, ahora(r.cambiada), r.id); return verFactura(fila(id)); },
    borrarFactura(id) {
      return tx(db, () => {
        const r = fila(id); if (!r.anulada) mal('Primero anula la factura.');
        q('DELETE FROM facturas WHERE id=?').run(r.id);
        if (siguiente() === r.numero + 1) poner('siguiente', r.numero); // era la última: el número se vuelve a usar
        return { siguiente: siguiente() };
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
      const { id, token: _t, cambiada, negocio: _n, ...resto } = f; const { id: _i, quitado, diseno, ...neg } = n;
      return { factura: resto, negocio: neg, diseno: diseno || general(), negocioId: n.id };
    },
  };
}
module.exports = { crear, ErrorUsuario, datosDiseno };
