'use strict';
// Existencias: la cantidad que hay es siempre la suma de los movimientos.
const { mal, texto, entero, dia, cantidad, r3 } = require('./comun');
const { norm, tx } = require('./db');

module.exports = function inventario(db, { hoy, dinero }) {
  const q = (s) => db.prepare(s);
  const COLS = `a.id,a.nombre,a.detalle,a.precio,a.negocio_id AS negocio,a.mensual,a.lleva,a.material,a.minimo,a.unidad,a.costo,
    (SELECT COALESCE(SUM(m.cant),0) FROM movimientos m WHERE m.articulo_id=a.id) AS hay`;
  const recetas = () => { const m = new Map(); for (const r of q('SELECT * FROM receta ORDER BY rowid').all()) { if (!m.has(r.articulo_id)) m.set(r.articulo_id, []); m.get(r.articulo_id).push({ id: r.material_id, cant: r.cant }); } return m; };
  const ver = (a, R) => ({ ...a, hay: r3(a.hay), receta: R.get(a.id) || [] });
  const lista = () => { const R = recetas(); return q(`SELECT ${COLS} FROM articulos a ORDER BY a.nombre COLLATE NOCASE`).all().map((a) => ver(a, R)); };
  const articulo = (id) => { const a = q(`SELECT ${COLS} FROM articulos a WHERE a.id=?`).get(+id || 0); return a ? ver(a, recetas()) : mal('Ese artículo ya no existe.', 404); };
  const mover = (id, cant, tipo, o = {}) => q('INSERT INTO movimientos(articulo_id,cant,tipo,factura_id,fecha,costo,nota,usuario_id,creada) VALUES(?,?,?,?,?,?,?,?,?)').run(id, cant, tipo, o.factura || null, o.fecha || hoy(), o.costo || 0, o.nota || '', o.u || null, Date.now());

  // El artículo de una línea: por el nombre exacto, o el que se eligió si el nombre todavía empieza igual ("Taza" -> "Taza azul de Ana").
  function buscador() {
    const l = q('SELECT id,nombre,lleva,lleva_desde,costo FROM articulos').all(); const id = new Map(l.map((a) => [a.id, a])); const nom = new Map(l.map((a) => [norm(a.nombre), a]));
    return { id: (x) => id.get(x), de: (linea) => { const n = norm(linea.nombre); const e = nom.get(n); if (e?.lleva) return e; const a = id.get(linea.art); return a && n.startsWith(norm(a.nombre)) ? a : e || null; } };
  }
  // Deja los movimientos de una factura igual a lo que dice la factura. Anulada o cotización: ninguno.
  function sincronizar(r) {
    q("DELETE FROM movimientos WHERE factura_id=?").run(r.id);
    if (r.tipo !== 'factura' || r.anulada) return;
    const B = buscador(); const R = recetas(); const baja = new Map(); const mas = (a, c) => { if (a?.lleva && c > 0 && (a.lleva_desde || 0) <= r.creada) baja.set(a.id, r3((baja.get(a.id) || 0) + c)); };
    const f = JSON.parse(r.datos);
    for (const l of f.lineas) { const a = B.de(l); if (!a) continue; mas(a, l.cant); for (const x of R.get(a.id) || []) mas(B.id(x.id), x.cant * l.cant); }
    for (const [id, c] of baja) mover(id, -c, 'venta', { factura: r.id, fecha: f.fecha, costo: B.id(id).costo, u: r.cambiada_por });
  }

  function guardar(id, d, u) {
    return tx(db, () => {
      const antes = id ? articulo(id) : null; const pon = (k, v) => (d[k] === undefined && antes ? antes[k] : v());
      const nombre = texto(d.nombre, 300) || mal('Escribe el nombre del artículo.');
      const material = pon('material', () => (d.material ? 1 : 0)); const mensual = material ? 0 : d.mensual ? 1 : 0;
      const lleva = mensual ? 0 : material ? 1 : pon('lleva', () => (d.lleva ? 1 : 0));
      const v = [nombre, texto(d.detalle, 1000, 20), Math.max(0, entero(d.precio || 0)), d.negocio ? +d.negocio : null, mensual, lleva, material,
        pon('minimo', () => Math.max(0, r3(Number(d.minimo) || 0))), pon('unidad', () => texto(d.unidad, 20)), pon('costo', () => Math.max(0, Math.min(1e12, Number(d.costo) || 0)))];
      if (antes && antes.lleva && !lleva && q('SELECT 1 FROM receta WHERE material_id=?').get(+id)) mal('Otros productos usan este material. Quítalo de ellos primero.');
      if (id) q('UPDATE articulos SET nombre=?,detalle=?,precio=?,negocio_id=?,mensual=?,lleva=?,material=?,minimo=?,unidad=?,costo=? WHERE id=?').run(...v, +id);
      else id = Number(q('INSERT INTO articulos(nombre,detalle,precio,negocio_id,mensual,lleva,material,minimo,unidad,costo) VALUES(?,?,?,?,?,?,?,?,?,?)').run(...v).lastInsertRowid);
      if (lleva) q('UPDATE articulos SET lleva_desde=COALESCE(lleva_desde,?) WHERE id=?').run(Date.now(), +id);
      if (Array.isArray(d.receta)) {
        q('DELETE FROM receta WHERE articulo_id=?').run(+id);
        for (const x of d.receta.slice(0, 40)) { const m = articulo(x.id); if (m.id === +id) mal('Un producto no puede llevarse a sí mismo.'); if (!m.lleva) mal(`"${m.nombre}" no lleva inventario.`); q('INSERT OR REPLACE INTO receta VALUES(?,?,?)').run(+id, m.id, cantidad(x.cant, `Escribe cuánto lleva de ${m.nombre}.`)); }
      }
      if (lleva && d.hay !== undefined && d.hay !== '' && d.hay !== null) ajustar(+id, d.hay, antes?.lleva ? 'Conteo' : 'Lo que había al empezar', u);
      return articulo(id);
    });
  }
  function ajustar(id, hay, nota, u) { const n = r3(Number(hay)); if (!Number.isFinite(n) || n < 0 || n > 1e7) mal('Escribe cuántos hay.'); const dif = r3(n - articulo(id).hay); if (dif) mover(id, dif, 'conteo', { nota, u }); }
  const conInventario = (id) => { const a = articulo(id); if (!a.lleva) mal('Este artículo no lleva inventario.'); return a; };

  return {
    lista, articulo, sincronizar, guardar, buscador,
    borrar(id) {
      const n = q('SELECT COUNT(*) n FROM mensualidades WHERE articulo_id=?').get(+id).n; if (n) mal(`Este servicio se le cobra cada mes a ${n} ${n === 1 ? 'cliente' : 'clientes'}. Quítaselo primero en Mensualidades.`);
      const p = q('SELECT a.nombre FROM receta r JOIN articulos a ON a.id=r.articulo_id WHERE r.material_id=?').get(+id); if (p) mal(`"${p.nombre}" usa este material. Quítalo de ahí primero.`);
      return tx(db, () => { q('DELETE FROM movimientos WHERE articulo_id=?').run(+id); q('DELETE FROM receta WHERE articulo_id=?').run(+id); q('DELETE FROM articulos WHERE id=?').run(+id); return {}; });
    },
    comprar(id, d, u) {
      return tx(db, () => {
        const a = conInventario(id); const cant = cantidad(d.cant, 'Escribe cuántos entraron.'); const total = Math.max(0, entero(d.total || 0)); const fecha = dia(d.fecha) || hoy();
        const costo = total ? total / cant : a.costo; const mv = Number(mover(a.id, cant, 'compra', { fecha, costo, nota: texto(d.nota, 200), u }).lastInsertRowid);
        if (total) q('UPDATE articulos SET costo=? WHERE id=?').run(costo, a.id);
        if (total && d.gasto) dinero.anotar({ tipo: 'salio', monto: total, fecha, categoria: 'Materiales y mercancía', concepto: `${a.nombre} (${cant})`, negocio: a.negocio, origen: 'compra', origenId: mv, u });
        return articulo(id);
      });
    },
    contar: (id, d, u) => tx(db, () => { const a = conInventario(id); if (d.hay === '' || d.hay == null) mal('Escribe cuántos hay.'); ajustar(a.id, d.hay, texto(d.nota, 200) || 'Conteo', u); return articulo(id); }),
    perder: (id, d, u) => tx(db, () => { const a = conInventario(id); mover(a.id, -cantidad(d.cant), 'perdida', { nota: texto(d.nota, 200), costo: a.costo, u }); return articulo(id); }),
    historial: (id) => q(`SELECT m.id,m.cant,m.tipo,m.fecha,m.nota,m.factura_id AS factura,f.numero,u.nombre AS quien FROM movimientos m LEFT JOIN facturas f ON f.id=m.factura_id LEFT JOIN usuarios u ON u.id=m.usuario_id WHERE m.articulo_id=? ORDER BY m.fecha DESC,m.id DESC LIMIT 60`).all(+id || 0).map((x) => ({ ...x })),
    bajos: () => lista().filter((a) => a.lleva && (a.hay < 0 || (a.minimo > 0 && a.hay <= a.minimo))),
  };
};
