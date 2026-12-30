'use strict';
// Propiedades alquiladas: cada mes sale su cobro y el pago cubre primero lo más viejo.
const { mal, texto, entero, dia, monto, masDias, diasEntre } = require('./comun');
const { masMeses, diaDeCobro, telefono, nombreMes } = require('../public/hoja');
const { tx } = require('./db');

module.exports = function propiedades(db, { hoy, dinero }) {
  const q = (s) => db.prepare(s); const id_ = (r) => Number(r.lastInsertRowid);
  const prop = (id) => q('SELECT * FROM propiedades WHERE id=? AND quitado=0').get(+id || 0) || mal('Esa propiedad ya no existe.', 404);
  const alq = (id) => q('SELECT * FROM alquileres WHERE id=?').get(+id || 0) || mal('Ese alquiler ya no existe.', 404);
  const crearMes = (a) => { q('INSERT INTO rentas(alquiler_id,periodo,vence,monto) VALUES(?,?,?,?)').run(a.id, a.proximo, diaDeCobro(a.proximo, a.dia), a.monto); a.proximo = masMeses(a.proximo, 1); q('UPDATE alquileres SET proximo=? WHERE id=?').run(a.proximo, a.id); };
  function generar() { return tx(db, () => { let n = 0; const m = hoy().slice(0, 7); for (const a of q('SELECT * FROM alquileres WHERE activo=1 AND proximo<=?').all(m)) while (a.proximo <= m) { crearMes(a); n++; } return n; }); }
  function verAlquiler(a) {
    const pend = q('SELECT id,periodo,vence,concepto,monto-pagado AS falta,pagado FROM rentas WHERE alquiler_id=? AND pagado<monto ORDER BY vence,id').all(a.id).map((x) => ({ ...x })); const debe = pend.reduce((s, x) => s + x.falta, 0); const tarde = pend.filter((x) => x.vence < hoy());
    const ult = q("SELECT MAX(periodo) p FROM rentas WHERE alquiler_id=? AND concepto='' AND pagado>=monto").get(a.id).p || '';
    return { id: a.id, propiedad: a.propiedad_id, inquilino: a.inquilino, telefono: a.telefono, monto: a.monto, dia: a.dia, deposito: a.deposito, activo: !!a.activo, pendientes: pend, debe, atrasado: tarde.reduce((s, x) => s + x.falta, 0), dias: tarde.length ? diasEntre(tarde[0].vence, hoy()) : 0,
      vence: pend[0]?.vence || diaDeCobro(a.proximo, a.dia), alDiaHasta: ult };
  }
  const dep = (v) => Math.max(0, entero(v || 0));
  const PG = "SELECT id,alquiler_id AS alquiler,monto,fecha,nota,aplicado FROM renta_pagos";
  const verPago = (p) => ({ ...p, aplicado: JSON.parse(p.aplicado) });
  const actual = (p) => q('SELECT * FROM alquileres WHERE propiedad_id=? AND activo=1').get(p);
  const lista = () => { generar(); return q('SELECT id,nombre,direccion,nota FROM propiedades WHERE quitado=0 ORDER BY nombre COLLATE NOCASE').all().map((p) => { const a = actual(p.id);
    return { ...p, alquiler: a ? verAlquiler(a) : null, anteriores: q('SELECT * FROM alquileres WHERE propiedad_id=? AND activo=0 ORDER BY id DESC').all(p.id).map(verAlquiler).filter((x) => x.debe > 0 || x.deposito > 0) }; }); };

  const GASTOS = "FROM dinero WHERE propiedad_id=? AND tipo='salio'";
  return {
    generar, lista,
    // Una propiedad completa: lo pendiente, los pagos, los gastos y cuánto ha dejado este año.
    ver(id) {
      prop(id); const p = lista().find((x) => x.id === +id); const ano = `${hoy().slice(0, 4)}-%`;
      const cobrado = q('SELECT COALESCE(SUM(monto),0) s FROM renta_pagos WHERE fecha LIKE ? AND alquiler_id IN (SELECT id FROM alquileres WHERE propiedad_id=?)').get(ano, p.id).s; const gastado = q(`SELECT COALESCE(SUM(monto),0) s ${GASTOS} AND fecha LIKE ?`).get(p.id, ano).s;
      return { ...p, cobrado, gastado, pagos: this.pagos(p.id), gastos: q(`SELECT id,monto,fecha,concepto,categoria ${GASTOS} ORDER BY fecha DESC,id DESC LIMIT 60`).all(p.id).map((x) => ({ ...x })) };
    },
    // Cómo va el cobro del mes: solo el alquiler, sin luz ni otros cargos.
    mes: () => { const r = q("SELECT COALESCE(SUM(monto),0) total,COALESCE(SUM(pagado),0) cobrado FROM rentas WHERE periodo=? AND concepto=''").get(hoy().slice(0, 7)); return { ...r }; },
    cargo(id, d) {
      const a = alq(id); if (!a.activo) mal('Ese inquilino ya se fue.'); const v = dia(d.vence) || hoy();
      return { id: id_(q('INSERT INTO rentas(alquiler_id,periodo,vence,monto,concepto) VALUES(?,?,?,?,?)').run(a.id, v.slice(0, 7), v, monto(d.monto, 'Escribe cuánto es.'), texto(d.concepto, 80) || mal('Escribe qué se le cobra.'))) };
    },
    borrarCargo(id) { const r = q("SELECT * FROM rentas WHERE id=? AND concepto<>''").get(+id || 0) || mal('Ese cargo ya no existe.', 404); if (r.pagado) mal('Ese cargo ya tiene un pago. Borra el pago primero.'); q('DELETE FROM rentas WHERE id=?').run(r.id); return {}; },
    guardar(id, d) {
      const v = [texto(d.nombre, 120) || mal('Escribe el nombre de la propiedad.'), texto(d.direccion, 200), texto(d.nota, 600, 10)];
      if (id) { prop(id); q('UPDATE propiedades SET nombre=?,direccion=?,nota=? WHERE id=?').run(...v, +id); return { id: +id }; } return { id: id_(q('INSERT INTO propiedades(nombre,direccion,nota) VALUES(?,?,?)').run(...v)) };
    },
    quitar(id) { prop(id); if (actual(+id)) mal('Tiene un inquilino. Termina el alquiler primero.'); q('UPDATE propiedades SET quitado=1 WHERE id=?').run(+id); return {}; },
    alquilar(p, d) {
      const x = prop(p); if (actual(x.id)) mal('Esta propiedad ya tiene inquilino.'); const desde = dia(d.desde) || mal('Pon la fecha del primer cobro.'); if (desde < masDias(hoy(), -800) || desde > masDias(hoy(), 400)) mal('Esa fecha está muy lejos.');
      const r = { id: id_(q('INSERT INTO alquileres(propiedad_id,inquilino,telefono,monto,dia,proximo,deposito) VALUES(?,?,?,?,?,?,?)').run(x.id, texto(d.inquilino, 120) || mal('Escribe el nombre del inquilino.'), telefono(texto(d.telefono, 40)), monto(d.monto, 'Escribe cuánto paga al mes.'), +desde.slice(8), desde.slice(0, 7), dep(d.deposito))) }; generar(); return r;
    },
    // El precio y el día nuevos valen para los meses que todavía no se han cobrado.
    cambiar(id, d) {
      return tx(db, () => { const a = alq(id); const m = monto(d.monto, 'Escribe cuánto paga al mes.'); const n = Math.round(+d.dia); if (!(n >= 1 && n <= 31)) mal('El día de pago va de 1 a 31.');
        q('UPDATE alquileres SET inquilino=?,telefono=?,monto=?,dia=?,deposito=? WHERE id=?').run(texto(d.inquilino, 120) || mal('Escribe el nombre del inquilino.'), telefono(texto(d.telefono, 40)), m, n, d.deposito === undefined ? a.deposito : dep(d.deposito), a.id);
        for (const r of q("SELECT id,periodo FROM rentas WHERE alquiler_id=? AND concepto='' AND pagado=0 AND vence>=?").all(a.id, hoy())) q('UPDATE rentas SET monto=?,vence=? WHERE id=?').run(m, diaDeCobro(r.periodo, n), r.id); return {}; });
    },
    terminar(id) { const a = alq(id); q('DELETE FROM rentas WHERE alquiler_id=? AND pagado=0 AND vence>?').run(a.id, hoy()); q('UPDATE alquileres SET activo=0 WHERE id=?').run(a.id); return {}; },
    devolver(id) { const a = alq(id); if (a.activo) mal('Eso es cuando el inquilino se va.'); q('UPDATE alquileres SET deposito=0 WHERE id=?').run(a.id); return {}; },
    perdonar(id) { const a = alq(id); if (a.activo) mal('Eso es solo para inquilinos que ya se fueron.'); q('UPDATE rentas SET monto=pagado WHERE alquiler_id=?').run(a.id); return {}; },
    pagar(id, d, u) {
      generar();
      return tx(db, () => {
        const a = alq(id); let queda = monto(d.monto, 'Escribe cuánto pagó.'); const total = queda; const aplicado = []; const f = dinero.fecha(d.fecha);
        for (let i = 0; queda > 0; i++) {
          let r = q('SELECT * FROM rentas WHERE alquiler_id=? AND pagado<monto ORDER BY vence,id').get(a.id);
          if (!r) { if (!a.activo) mal('Eso es más de lo que debe.'); if (i > 36) mal('Ese pago cubre demasiados meses. Revisa el monto.'); crearMes(a); r = q('SELECT * FROM rentas WHERE alquiler_id=? AND pagado<monto ORDER BY vence,id').get(a.id); }
          const x = Math.min(queda, r.monto - r.pagado); q('UPDATE rentas SET pagado=pagado+? WHERE id=?').run(x, r.id); aplicado.push({ renta: r.id, periodo: r.periodo, concepto: r.concepto, monto: x, completo: x === r.monto - r.pagado }); queda -= x;
        }
        const p = id_(q('INSERT INTO renta_pagos(alquiler_id,monto,fecha,nota,aplicado) VALUES(?,?,?,?,?)').run(a.id, total, f, texto(d.nota, 200), JSON.stringify(aplicado))); const pr = q('SELECT nombre FROM propiedades WHERE id=?').get(a.propiedad_id).nombre;
        dinero.anotar({ tipo: 'entro', monto: total, fecha: f, categoria: 'Alquileres', concepto: `${a.inquilino}, ${pr}: ${aplicado.map((y) => y.concepto || nombreMes(y.periodo)).join(', ')}`.slice(0, 200), origen: 'alquiler', origenId: p, u }); return this.recibo(p);
      });
    },
    recibo(p) { const x = q(`${PG} WHERE id=?`).get(+p || 0) || mal('Ese pago ya no existe.', 404); const a = alq(x.alquiler); return { ...verPago(x), inquilino: a.inquilino, telefono: a.telefono, propiedad: q('SELECT nombre,direccion FROM propiedades WHERE id=?').get(a.propiedad_id), debe: verAlquiler(a).debe }; },
    pagos: (p) => q(`${PG} WHERE alquiler_id IN (SELECT id FROM alquileres WHERE propiedad_id=?) ORDER BY fecha DESC,id DESC LIMIT 60`).all(+p || 0).map((x) => ({ ...verPago(x), inquilino: alq(x.alquiler).inquilino })),
    // Se llama desde dinero.borrar, dentro de su misma transacción.
    deshacer(p) {
      const x = q(`${PG} WHERE id=?`).get(p); if (!x) return; for (const r of verPago(x).aplicado) q('UPDATE rentas SET pagado=MAX(0,pagado-?) WHERE id=?').run(r.monto, r.renta); q('DELETE FROM renta_pagos WHERE id=?').run(p);
      for (;;) { const r = q("SELECT * FROM rentas WHERE alquiler_id=? AND concepto='' ORDER BY periodo DESC").get(x.alquiler); if (!r || r.pagado || r.periodo <= hoy().slice(0, 7)) break; q('DELETE FROM rentas WHERE id=?').run(r.id); q('UPDATE alquileres SET proximo=? WHERE id=?').run(r.periodo, x.alquiler); } // los meses adelantados vuelven a esperar su fecha
    },
    borrarPago(p, borrar) { const x = q("SELECT id FROM dinero WHERE origen='alquiler' AND origen_id=?").get(+p); if (!x) mal('Ese pago ya se borró.', 404); return borrar(x.id); },
  };
};
