'use strict';
// Impresoras y equipos: cuidados que tocan por días o por uso, con su historial.
const { mal, texto, entero, dia, masDias, diasEntre } = require('./comun');
const { tx } = require('./db');

module.exports = function impresoras(db, { hoy, dinero }) {
  const q = (s) => db.prepare(s); const id_ = (r) => Number(r.lastInsertRowid);
  const equipo = (id) => q('SELECT * FROM impresoras WHERE id=? AND quitado=0').get(+id || 0) || mal('Esa impresora ya no está.', 404);
  const cuidado = (id) => q('SELECT * FROM cuidados WHERE id=?').get(+id || 0) || mal('Ese cuidado ya no existe.', 404);
  const n0 = (v, max = 1e9) => { const n = Math.round(Number(v) || 0); return n >= 0 && n <= max ? n : mal('Hay un número que no es válido.'); };
  function verCuidado(c, e) {
    const fecha = c.dias ? masDias(c.ultimo, c.dias) : ''; const faltan = fecha ? diasEntre(hoy(), fecha) : null; const uso = c.uso ? c.ultimo_uso + c.uso - e.uso : null;
    return { id: c.id, nombre: c.nombre, como: c.como, dias: c.dias, uso: c.uso, ultimo: c.ultimo, fecha, faltan, faltaUso: uso, toca: (faltan !== null && faltan <= 0) || (uso !== null && uso <= 0) };
  }
  const ver = (e) => ({ id: e.id, nombre: e.nombre, modelo: e.modelo, clase: e.clase, conexion: e.conexion, nota: e.nota, uso: e.uso, cuidados: q('SELECT * FROM cuidados WHERE impresora_id=? ORDER BY id').all(e.id).map((c) => verCuidado(c, e)) });
  const lista = () => q('SELECT * FROM impresoras WHERE quitado=0 ORDER BY nombre COLLATE NOCASE').all().map(ver);
  function datosCuidado(d) { const v = [texto(d.nombre, 120) || mal('Escribe qué hay que hacer.'), texto(d.como, 600, 10), n0(d.dias, 3650), n0(d.uso)]; if (!v[2] && !v[3]) mal('Pon cada cuántos días o cada cuántas impresiones toca.'); return v; }
  const nuevo = (e, d) => q('INSERT INTO cuidados(impresora_id,nombre,como,dias,uso,ultimo,ultimo_uso) VALUES(?,?,?,?,?,?,?)').run(e.id, ...datosCuidado(d), dia(d.ultimo) || hoy(), e.uso);
  return {
    lista, tocan: () => lista().flatMap((e) => e.cuidados.filter((c) => c.toca).map((c) => ({ ...c, impresora: e.nombre, impresoraId: e.id }))),
    guardar(id, d) {
      return tx(db, () => {
        const v = [texto(d.nombre, 80) || mal('Escribe el nombre de la impresora.'), texto(d.modelo, 120), texto(d.clase, 30), texto(d.conexion, 20), texto(d.nota, 600, 10)];
        if (id) { equipo(id); q('UPDATE impresoras SET nombre=?,modelo=?,clase=?,conexion=?,nota=? WHERE id=?').run(...v, +id); return ver(equipo(id)); }
        const e = equipo(id_(q('INSERT INTO impresoras(nombre,modelo,clase,conexion,nota,uso) VALUES(?,?,?,?,?,?)').run(...v, n0(d.uso)))); for (const c of (Array.isArray(d.cuidados) ? d.cuidados : []).slice(0, 20)) nuevo(e, c); return ver(e);
      });
    },
    quitar(id) { equipo(id); q('UPDATE impresoras SET quitado=1 WHERE id=?').run(+id); return {}; },
    contador(id, d) { const e = equipo(id); const n = n0(d.uso); if (n < e.uso && !d.corregir) mal(`El contador iba por ${e.uso}. Si ese número estaba mal, marca "Corregir".`); q('UPDATE impresoras SET uso=? WHERE id=?').run(n, e.id); if (n < e.uso) q('UPDATE cuidados SET ultimo_uso=MIN(ultimo_uso,?) WHERE impresora_id=?').run(n, e.id); return ver(equipo(id)); },
    agregarCuidado(id, d) { const e = equipo(id); nuevo(e, d); return ver(e); },
    guardarCuidado(id, d) { const c = cuidado(id); q('UPDATE cuidados SET nombre=?,como=?,dias=?,uso=?,ultimo=? WHERE id=?').run(...datosCuidado(d), dia(d.ultimo) || c.ultimo, c.id); return {}; },
    borrarCuidado(id) { cuidado(id); q('DELETE FROM cuidados WHERE id=?').run(+id); return {}; },
    hecho(id, d, u) {
      return tx(db, () => {
        const c = cuidado(id); const e = equipo(c.impresora_id); const f = dinero.fecha(d.fecha); const costo = Math.max(0, entero(d.costo || 0));
        q('INSERT INTO cuidados_hechos(impresora_id,nombre,fecha,uso,costo,nota,usuario_id) VALUES(?,?,?,?,?,?,?)').run(e.id, c.nombre, f, e.uso, costo, texto(d.nota, 300), u || null); q('UPDATE cuidados SET ultimo=?,ultimo_uso=? WHERE id=?').run(f, e.uso, c.id);
        if (costo) dinero.anotar({ tipo: 'salio', monto: costo, fecha: f, categoria: 'Impresoras y equipos', concepto: `${e.nombre}: ${c.nombre}`, u }); return ver(e);
      });
    },
    arreglo(id, d, u) {
      return tx(db, () => { const e = equipo(id); const f = dinero.fecha(d.fecha); const costo = Math.max(0, entero(d.costo || 0)); const n = texto(d.nombre, 120) || mal('Escribe qué se le hizo.'); q('INSERT INTO cuidados_hechos(impresora_id,nombre,fecha,uso,costo,nota,usuario_id) VALUES(?,?,?,?,?,?,?)').run(e.id, n, f, e.uso, costo, texto(d.nota, 300), u || null);
        if (costo) dinero.anotar({ tipo: 'salio', monto: costo, fecha: f, categoria: 'Impresoras y equipos', concepto: `${e.nombre}: ${n}`, u }); return {}; });
    },
    historial: (id) => q('SELECT h.id,h.nombre,h.fecha,h.uso,h.costo,h.nota,u.nombre AS quien FROM cuidados_hechos h LEFT JOIN usuarios u ON u.id=h.usuario_id WHERE h.impresora_id=? ORDER BY h.fecha DESC,h.id DESC LIMIT 60').all(+id || 0).map((x) => ({ ...x })),
  };
};
