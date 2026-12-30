'use strict';
// Todo lo que entra y sale, gastos fijos, deudas y el dinero que otros dan a guardar (este último nunca se mezcla).
const { mal, texto, entero, dia, uno, monto, diasEntre, CADA, avanzar } = require('./comun');
const { tx } = require('./db');
const CATEGORIAS = ['Materiales y mercancía', 'Luz, agua e internet', 'Comida y casa', 'Transporte', 'Impresoras y equipos', 'Propiedades', 'Salud', 'Escuela', 'Otros'];

module.exports = function dinero(db, { hoy }) {
  const q = (s) => db.prepare(s); const id_ = (r) => Number(r.lastInsertRowid);
  const VIVO = "NOT (origen='factura' AND origen_id IN (SELECT id FROM facturas WHERE anulada=1))";
  const fecha = (v) => { const f = dia(v) || hoy(); return f > hoy() ? mal('La fecha no puede ser de un día que no ha llegado.') : f; };
  const anotar = (x) => id_(q('INSERT INTO dinero(tipo,monto,fecha,categoria,concepto,negocio_id,origen,origen_id,antes,propiedad_id,usuario_id,creada) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(x.tipo, x.monto, x.fecha || hoy(), x.categoria || '', x.concepto || '', x.negocio || null, x.origen || '', x.origenId || null, x.antes || null, x.propiedad || null, x.u || null, Date.now()));
  const fijo = (id) => q('SELECT * FROM fijos WHERE id=?').get(+id || 0) || mal('Ese gasto fijo ya no existe.', 404);
  const deuda = (id) => q('SELECT * FROM deudas WHERE id=?').get(+id || 0) || mal('Esa deuda ya no existe.', 404);
  const cuenta = (id) => q('SELECT * FROM guardado WHERE id=? AND quitado=0').get(+id || 0) || mal('Esa persona ya no está.', 404);
  const saldo = (id) => q('SELECT COALESCE(SUM(monto),0) s FROM guardado_movs WHERE cuenta_id=?').get(id).s;
  const verDeuda = (d) => { const pagos = q('SELECT id,monto,interes,fecha,nota FROM deuda_pagos WHERE deuda_id=? ORDER BY fecha DESC,id DESC').all(d.id).map((p) => ({ ...p })); const pagado = pagos.reduce((a, p) => a + p.monto - p.interes, 0); return { ...d, pagos, pagado, falta: d.monto - pagado }; };
  const deudas = () => q('SELECT * FROM deudas ORDER BY proximo IS NULL,proximo,id').all().map(verDeuda);
  const fijos = () => q('SELECT * FROM fijos WHERE activo=1 ORDER BY proximo,id').all().map((f) => ({ ...f, faltan: diasEntre(hoy(), f.proximo) }));
  const guardado = () => q('SELECT id,persona,telefono,nota FROM guardado WHERE quitado=0 ORDER BY persona COLLATE NOCASE').all().map((g) => ({ ...g, saldo: saldo(g.id) }));
  const mes = (p) => { const r = q(`SELECT COALESCE(SUM(CASE WHEN tipo='entro' THEN monto END),0) entro,COALESCE(SUM(CASE WHEN tipo='salio' THEN monto END),0) salio FROM dinero WHERE substr(fecha,1,7)=? AND ${VIVO}`).get(p); return { ...r }; };

  return {
    anotar, fecha, CATEGORIAS, fijos, deudas, guardado, mes,
    ver(p) {
      p = /^\d{4}-\d\d$/.test(p || '') ? p : hoy().slice(0, 7);
      return { mes: p, ...mes(p), categorias: CATEGORIAS,
        porCategoria: q(`SELECT categoria,SUM(monto) monto FROM dinero WHERE tipo='salio' AND substr(fecha,1,7)=? GROUP BY categoria ORDER BY 2 DESC`).all(p).map((x) => ({ ...x })),
        movimientos: q(`SELECT d.id,d.tipo,d.monto,d.fecha,d.categoria,d.concepto,d.negocio_id AS negocio,d.origen,d.origen_id AS origenId,u.nombre AS quien FROM dinero d LEFT JOIN usuarios u ON u.id=d.usuario_id WHERE substr(d.fecha,1,7)=? AND ${VIVO} ORDER BY d.fecha DESC,d.id DESC LIMIT 1000`).all(p).map((x) => ({ ...x })),
        fijos: fijos(), deudas: deudas(), guardado: guardado(), propiedades: q('SELECT id,nombre FROM propiedades WHERE quitado=0 ORDER BY nombre COLLATE NOCASE').all().map((x) => ({ ...x })) };
    },
    // Lo que se cobró de una factura: la diferencia con lo que ya tenía pagado.
    cobro(f, antes, ahora, o = {}) { if (ahora !== antes) anotar({ tipo: 'entro', monto: ahora - antes, fecha: o.fecha && o.fecha < hoy() ? o.fecha : hoy(), categoria: 'Facturas', concepto: o.concepto || '', negocio: f.negocio_id, origen: 'factura', origenId: f.id, u: o.u }); },
    registrar(d, u) {
      const tipo = uno(d.tipo, ['salio', 'entro']); const categoria = texto(d.categoria, 60) || (tipo === 'salio' ? 'Otros' : 'Otros ingresos');
      return { id: anotar({ tipo, monto: monto(d.monto), fecha: fecha(d.fecha), categoria, concepto: texto(d.concepto, 200), negocio: +d.negocio && q('SELECT 1 FROM negocios WHERE id=?').get(+d.negocio) ? +d.negocio : null, propiedad: tipo === 'salio' && q('SELECT 1 FROM propiedades WHERE id=?').get(+d.propiedad || 0) ? +d.propiedad : null, u }) };
    },
    // Borrar un pago lo deshace también donde se hizo.
    borrar(id, { propiedades } = {}) {
      return tx(db, () => {
        const x = q('SELECT * FROM dinero WHERE id=?').get(+id || 0) || mal('Eso ya se borró.', 404);
        if (x.origen === 'factura') mal('Este pago es de una factura. Corrígelo abriendo la factura.');
        if (x.origen === 'compra') q("DELETE FROM movimientos WHERE id=? AND tipo='compra'").run(x.origen_id);
        if (x.origen === 'fijo') { const f = q('SELECT * FROM fijos WHERE id=?').get(x.origen_id); if (f && x.antes && (x.antes < f.proximo || !f.activo)) q('UPDATE fijos SET proximo=?,activo=1 WHERE id=?').run(x.antes, f.id); }
        if (x.origen === 'deuda') { const p = q('SELECT deuda_id FROM deuda_pagos WHERE id=?').get(x.origen_id); if (p && x.antes) q('UPDATE deudas SET proximo=? WHERE id=?').run(x.antes, p.deuda_id); q('DELETE FROM deuda_pagos WHERE id=?').run(x.origen_id); }
        if (x.origen === 'alquiler') propiedades.deshacer(x.origen_id);
        q('DELETE FROM dinero WHERE id=?').run(x.id); return {};
      });
    },
    guardarFijo(id, d) {
      const f = dia(d.proximo) || mal('Pon la fecha del próximo pago.'); const v = [texto(d.nombre, 120) || mal('Escribe qué se paga.'), Math.max(0, entero(d.monto || 0)), texto(d.categoria, 60) || 'Otros', +d.negocio || null, uno(d.cada, CADA), f, +f.slice(8)];
      if (id) { const a = fijo(id); if (a.proximo === f) v[6] = a.dia; q('UPDATE fijos SET nombre=?,monto=?,categoria=?,negocio_id=?,cada=?,proximo=?,dia=? WHERE id=?').run(...v, a.id); return { id: a.id }; }
      return { id: id_(q('INSERT INTO fijos(nombre,monto,categoria,negocio_id,cada,proximo,dia) VALUES(?,?,?,?,?,?,?)').run(...v)) };
    },
    quitarFijo(id) { fijo(id); q('UPDATE fijos SET activo=0 WHERE id=?').run(+id); return {}; },
    pagarFijo(id, d, u) {
      return tx(db, () => {
        const f = fijo(id); if (!f.activo) mal('Ese gasto fijo ya está pagado o quitado.', 409); if (d.proximo && d.proximo !== f.proximo) mal('Este pago ya se anotó en otro equipo.', 409);
        const x = anotar({ tipo: 'salio', monto: monto(d.monto || f.monto), fecha: fecha(d.fecha), categoria: f.categoria, concepto: f.nombre, negocio: f.negocio_id, origen: 'fijo', origenId: f.id, antes: f.proximo, u });
        if (f.cada === 'unico') q('UPDATE fijos SET activo=0 WHERE id=?').run(f.id); else q('UPDATE fijos SET proximo=? WHERE id=?').run(avanzar(f.proximo, f.cada, f.dia), f.id); return { id: x };
      });
    },
    guardarDeuda(id, d, u) {
      return tx(db, () => {
        const sentido = uno(d.sentido, ['debo', 'medeben']); const prox = dia(d.proximo); const total = monto(d.monto, 'Escribe cuánto es.');
        const v = [sentido, texto(d.persona, 120) || mal(sentido === 'debo' ? 'Escribe a quién se le debe.' : 'Escribe quién debe.'), texto(d.concepto, 200), total, Math.max(0, entero(d.cuota || 0)), uno(d.cada, CADA), prox || null, prox ? +prox.slice(8) : null];
        if (id) { const a = verDeuda(deuda(id)); if (a.sentido !== sentido && a.pagos.length) mal('Ya tiene pagos: no se puede cambiar de lado.'); if (total < a.pagado) mal('Ya se pagó más que eso.'); if (prox && a.proximo === prox) v[7] = a.dia; q('UPDATE deudas SET sentido=?,persona=?,concepto=?,monto=?,cuota=?,cada=?,proximo=?,dia=? WHERE id=?').run(...v, a.id); return verDeuda(deuda(id)); }
        const f = fecha(d.fecha); const n = id_(q('INSERT INTO deudas(sentido,persona,concepto,monto,cuota,cada,proximo,dia,fecha) VALUES(?,?,?,?,?,?,?,?,?)').run(...v, f));
        if (d.mover) anotar({ tipo: sentido === 'debo' ? 'entro' : 'salio', monto: total, fecha: f, categoria: 'Deudas y préstamos', concepto: sentido === 'debo' ? `Préstamo de ${v[1]}` : `Prestado a ${v[1]}`, u });
        return verDeuda(deuda(n));
      });
    },
    pagarDeuda(id, d, u) {
      return tx(db, () => {
        const x = verDeuda(deuda(id)); const m = monto(d.monto, 'Escribe cuánto se pagó.'); const interes = Math.max(0, entero(d.interes || 0)); if (interes > m) mal('El interés no puede ser mayor que el pago.');
        if (m - interes > x.falta) mal('Eso es más de lo que falta. Si una parte es interés, ponla en su casilla.'); const f = fecha(d.fecha);
        const p = id_(q('INSERT INTO deuda_pagos(deuda_id,monto,interes,fecha,nota) VALUES(?,?,?,?,?)').run(x.id, m, interes, f, texto(d.nota, 200)));
        anotar({ tipo: x.sentido === 'debo' ? 'salio' : 'entro', monto: m, fecha: f, categoria: 'Deudas y préstamos', concepto: x.sentido === 'debo' ? `Pago a ${x.persona}` : `Pago de ${x.persona}`, origen: 'deuda', origenId: p, antes: x.proximo, u });
        if (x.proximo && x.cada !== 'unico') q('UPDATE deudas SET proximo=? WHERE id=?').run(avanzar(x.proximo, x.cada, x.dia), x.id); return verDeuda(deuda(id));
      });
    },
    borrarPagoDeuda(p, borrar) { const x = q("SELECT id FROM dinero WHERE origen='deuda' AND origen_id=?").get(+p); if (!x) mal('Ese pago ya se borró.', 404); return borrar(x.id); },
    borrarDeuda(id) {
      return tx(db, () => { const x = verDeuda(deuda(id)); if (x.pagos.length && x.falta > 0) mal('Esta deuda tiene pagos anotados. Bórralos primero si fue un error.'); q("UPDATE dinero SET origen='' WHERE origen='deuda' AND origen_id IN (SELECT id FROM deuda_pagos WHERE deuda_id=?)").run(x.id); q('DELETE FROM deuda_pagos WHERE deuda_id=?').run(x.id); q('DELETE FROM deudas WHERE id=?').run(x.id); return {}; });
    },
    // --- Dinero guardado de otras personas ---
    guardarPersona(id, d) {
      const v = [texto(d.persona, 120) || mal('Escribe de quién es el dinero.'), texto(d.telefono, 40), texto(d.nota, 300, 5)];
      if (id) { cuenta(id); q('UPDATE guardado SET persona=?,telefono=?,nota=? WHERE id=?').run(...v, +id); return { id: +id }; }
      return { id: id_(q('INSERT INTO guardado(persona,telefono,nota) VALUES(?,?,?)').run(...v)) };
    },
    quitarPersona(id) { cuenta(id); if (saldo(+id)) mal('Todavía tiene dinero guardado. Anota el retiro primero.'); q('UPDATE guardado SET quitado=1 WHERE id=?').run(+id); return {}; },
    persona(id) { const g = cuenta(id); return { id: g.id, persona: g.persona, telefono: g.telefono, nota: g.nota, saldo: saldo(g.id), movimientos: q('SELECT m.id,m.monto,m.fecha,m.nota,u.nombre AS quien FROM guardado_movs m LEFT JOIN usuarios u ON u.id=m.usuario_id WHERE cuenta_id=? ORDER BY m.fecha DESC,m.id DESC LIMIT 300').all(g.id).map((x) => ({ ...x })) }; },
    moverGuardado(id, d, u) {
      return tx(db, () => {
        const g = cuenta(id); const m = monto(d.monto); const saca = d.que === 'saca'; if (saca && m > saldo(g.id)) mal('No tiene tanto guardado.');
        q('INSERT INTO guardado_movs(cuenta_id,monto,fecha,nota,usuario_id,creada) VALUES(?,?,?,?,?,?)').run(g.id, saca ? -m : m, fecha(d.fecha), texto(d.nota, 200), u || null, Date.now()); return { id: g.id, saldo: saldo(g.id) };
      });
    },
    borrarGuardado(mov) {
      return tx(db, () => { const x = q('SELECT * FROM guardado_movs WHERE id=?').get(+mov || 0) || mal('Eso ya se borró.', 404); if (saldo(x.cuenta_id) - x.monto < 0) mal('No se puede borrar: quedaría sacado más de lo que hay.'); q('DELETE FROM guardado_movs WHERE id=?').run(x.id); return { id: x.cuenta_id }; });
    },
  };
};
