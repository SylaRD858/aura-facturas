'use strict';
const crypto = require('node:crypto');
const { tx, norm } = require('./db');
const { calcular, estado, completar, numero, telefono } = require('../public/hoja');

const REF = /^[\w-]{10,64}$/;
class ErrorUsuario extends Error { constructor(m, st = 400) { super(m); this.estado = st; } }
const mal = (m, st) => { throw new ErrorUsuario(m, st); };

const texto = (v, max, renglones = 1) => String(v ?? '').replace(/\r/g, '').split('\n').slice(0, renglones).join('\n').trim().slice(0, max);
const entero = (v, max = 1e12) => { const n = Math.round(Number(v)); return Number.isFinite(n) && Math.abs(n) <= max ? n : mal('Hay un monto que no es válido.'); };
const dia = (v) => (/^\d{4}-\d\d-\d\d$/.test(v || '') && !Number.isNaN(Date.parse(v)) ? v : '');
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

function crear(db) {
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
    const o = { id: r.id, tipo: r.tipo, numero: r.numero, negocio: r.negocio_id, ...JSON.parse(r.datos), total: r.total, abono: r.abono, pagada: r.pagada || '', anulada: !!r.anulada, token: r.token, cambiada: r.cambiada };
    if (r.tipo === 'cotizacion') { o.facturada = facturaDe(r.id); return { ...o, estado: r.anulada ? 'anulada' : o.facturada ? 'facturada' : 'abierta' }; }
    return { ...o, origen: r.origen ? enlazada(q('SELECT id,numero FROM facturas WHERE id=?').get(r.origen)) : null, estado: estado(o) };
  };
  // Fecha en que quedó pagada completa; se borra si deja de estarlo.
  const anotarPago = (id) => q("UPDATE facturas SET pagada=CASE WHEN tipo='factura' AND total>0 AND abono>=total THEN COALESCE(pagada,?) END WHERE id=?").run(new Date().toLocaleDateString('en-CA'), id);
  const conQuien = (r) => ({ ...verFactura(r), creada: r.creada, creadaPor: nombreDe(r.creada_por), cambiadaPor: nombreDe(r.cambiada_por) });
  const VC = 'id,nombre,telefono,rnc,correo,direccion'; const VA = 'id,nombre,detalle,precio,negocio_id AS negocio';
  // Al guardar un documento, el cliente y los artículos nuevos quedan guardados también.
  function recordar(f, negocioId, antes = []) {
    const c = f.cliente; const k = norm(c.nombre);
    if (k) {
      const v = q(`SELECT ${VC} FROM clientes WHERE clave=?`).get(k);
      if (v) q('UPDATE clientes SET telefono=?,rnc=?,correo=?,direccion=? WHERE id=?').run(c.telefono || v.telefono, c.rnc || v.rnc, c.correo || v.correo, c.direccion || v.direccion, v.id);
      else q('INSERT INTO clientes(clave,nombre,telefono,rnc,correo,direccion) VALUES(?,?,?,?,?,?)').run(k, c.nombre, c.telefono, c.rnc, c.correo, c.direccion);
    }
    const hay = new Set([...q('SELECT nombre FROM articulos').all(), ...antes].map((x) => norm(x.nombre)));
    for (const l of f.lineas) { const n = norm(l.nombre); if (!hay.has(n)) { hay.add(n); q('INSERT INTO articulos(nombre,detalle,precio,negocio_id) VALUES(?,?,?,?)').run(l.nombre, l.detalle, Math.max(0, l.precio), negocioId); } }
  }
  const ahora = (antes = 0) => Math.max(Date.now(), antes + 1);
  const buscable = (num, f) => norm([numero(num), num, f.cliente.nombre, f.cliente.telefono, f.cliente.telefono.replace(/\D/g, ''), f.cliente.rnc, ...f.lineas.map((l) => l.nombre)].join(' '));

  return {
    ErrorUsuario, ajuste, poner, negocio,
    datos: () => ({
      negocios: q(`SELECT ${COLS} FROM negocios ORDER BY id`).all().map(verNegocio), articulos: q(`SELECT ${VA} FROM articulos ORDER BY nombre COLLATE NOCASE`).all(),
      clientes: q(`SELECT ${VC} FROM clientes ORDER BY clave`).all(), diseno: general(), siguiente: numeros(),
    }),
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
    borrarCliente(id) { q('DELETE FROM clientes WHERE id=?').run(+id); return {}; },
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
      const v = [nombre, texto(d.detalle, 1000, 20), Math.max(0, entero(d.precio || 0)), d.negocio ? negocio(d.negocio).id : null];
      if (id) { if (!q('UPDATE articulos SET nombre=?,detalle=?,precio=?,negocio_id=? WHERE id=?').run(...v, +id).changes) mal('Ese artículo ya no existe.', 404); } else id = q('INSERT INTO articulos(nombre,detalle,precio,negocio_id) VALUES(?,?,?,?)').run(...v).lastInsertRowid;
      return q(`SELECT ${VA} FROM articulos WHERE id=?`).get(+Number(id));
    },
    borrarArticulo(id) { q('DELETE FROM articulos WHERE id=?').run(+id); return {}; },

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
      return { ...s, borradores, facturas: q(`SELECT * FROM facturas ${W} ORDER BY numero DESC LIMIT 50 OFFSET ?`).all(...a, Math.max(0, +desde || 0)).map((r) => { const f = verFactura(r); return { id: f.id, numero: f.numero, negocio: f.negocio, fecha: f.fecha, vence: f.vence, cliente: f.cliente.nombre, primero: f.lineas[0].nombre, total: f.total, abono: f.abono, estado: f.estado }; }) };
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
        const num = siguiente(tipo); const t = ahora();
        const r = q('INSERT INTO facturas(tipo,numero,ref,negocio_id,fecha,datos,buscar,total,abono,cambiada,creada,creada_por,cambiada_por,origen) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(tipo, num, ref, n.id, f.fecha, JSON.stringify(f), buscable(num, f), total, abono, t, t, u, u, origen);
        poner(TIPO[tipo].clave, num + 1); q('DELETE FROM borradores WHERE ref=?').run(ref); recordar(f, n.id); anotarPago(r.lastInsertRowid);
        return verFactura(fila(Number(r.lastInsertRowid)));
      });
    },
    cambiarFactura(id, d, u = null) {
      return tx(db, () => {
        const r = fila(id); const { f, abono, total } = datosFactura(d, r.tipo); const { esta } = TIPO[r.tipo];
        if (r.anulada) mal(`${esta} está anulada. Recupérala antes de cambiarla.`);
        if (+d.cambiada !== r.cambiada) mal(`${esta} se cambió en otro equipo. Ábrela otra vez para ver lo último.`, 409);
        const n = negocio(d.negocio).id;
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
        if (r.abono > 0) mal('Esta factura ya tiene pagos. Corrige lo pagado primero.'); if (r.origen) mal('Esta factura salió de una cotización. Si no va, anúlala.');
        const num = siguiente('cotizacion'); const f = JSON.parse(r.datos);
        f.vence ||= new Date(Date.parse(`${f.fecha}T12:00:00Z`) + 15 * 864e5).toISOString().slice(0, 10);
        q("UPDATE facturas SET tipo='cotizacion',numero=?,datos=?,buscar=?,cambiada=?,cambiada_por=? WHERE id=?").run(num, JSON.stringify(f), buscable(num, f), ahora(r.cambiada), u, r.id);
        poner(TIPO.cotizacion.clave, num + 1); if (siguiente('factura') === r.numero + 1) poner(TIPO.factura.clave, r.numero);
        return verFactura(fila(id));
      });
    },
    anular(id, si, u = null) {
      return tx(db, () => {
        const r = fila(id);
        if (!si && r.origen) { const h = facturaDe(r.origen); if (h && h.id !== r.id) mal(`Su cotización ya tiene otra factura: la ${numero(h.numero)}.`, 409); }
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
      const { id, token: _t, cambiada, negocio: _n, origen: _o, facturada: _f, estado: _e, ...resto } = f; const { id: _i, quitado, diseno, ...neg } = n;
      return { factura: resto, negocio: neg, diseno: diseno || general(), negocioId: n.id };
    },
  };
}
module.exports = { crear, ErrorUsuario, REF };
