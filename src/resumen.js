'use strict';
// Lo que hay que atender hoy y los números del inicio. Lo privado solo sale para quien tiene permiso.
const { diasEntre } = require('./comun');
const { dinero: D$, numero, fecha } = require('../public/hoja');
const cuando = (n) => (n < 0 ? `atrasado ${-n} ${n === -1 ? 'día' : 'días'}` : n === 0 ? 'es hoy' : n === 1 ? 'es mañana' : `en ${n} días`);

module.exports = function resumen(db, { hoy, I, D, P, M }) {
  const q = (s) => db.prepare(s);
  const porCobrar = () => q("SELECT id,numero,negocio_id AS negocio,datos,total-abono AS falta,cambiada,abono FROM facturas WHERE tipo='factura' AND anulada=0 AND abono<total ORDER BY fecha,id").all().map(({ datos, ...r }) => { const f = JSON.parse(datos); return { ...r, cliente: f.cliente.nombre || f.lineas[0].nombre, vence: f.vence || '' }; });
  function avisos(yo) {
    const l = []; const pon = (clase, orden, titulo, sub, url) => l.push({ clase, orden, titulo, sub, url });
    if (yo.finanzas) {
      for (const f of D.fijos()) if (f.faltan <= 3) pon('pagar', f.faltan, `Pagar ${f.nombre}`, `${f.monto ? `${D$(f.monto)}, ` : ''}${cuando(f.faltan)}`, '#/dinero/fijos');
      for (const d of D.deudas()) if (d.falta > 0 && d.proximo) { const n = diasEntre(hoy(), d.proximo); if (n <= 3) pon(d.sentido === 'debo' ? 'pagar' : 'cobrar', n, d.sentido === 'debo' ? `Pagar a ${d.persona}` : `Cobrar a ${d.persona}`, `${D$(d.cuota ? Math.min(d.cuota, d.falta) : d.falta)}, ${cuando(n)}`, '#/dinero/deudas'); }
      for (const p of P.lista()) if (p.alquiler?.atrasado) pon('cobrar', -p.alquiler.dias, `${p.alquiler.inquilino} debe el alquiler`, `${p.nombre}: ${D$(p.alquiler.atrasado)}, atrasado ${p.alquiler.dias} ${p.alquiler.dias === 1 ? 'día' : 'días'}`, `#/propiedad/${p.id}`);
        else if (p.alquiler?.debe) { const n = diasEntre(hoy(), p.alquiler.vence); if (n <= 1) pon('cobrar', n, `${n ? 'Mañana' : 'Hoy'} paga ${p.alquiler.inquilino}`, `${p.nombre}: ${D$(p.alquiler.debe)}`, `#/propiedad/${p.id}`); }
    }
    for (const f of porCobrar()) if (f.vence && f.vence < hoy()) pon('cobrar', diasEntre(hoy(), f.vence), `Factura ${numero(f.numero)} vencida`, `${f.cliente}: ${D$(f.falta)}, desde el ${fecha(f.vence)}`, `#/factura/${f.id}`);
    for (const c of M.tocan()) pon('impresora', c.faltan ?? 0, `${c.impresora}: ${c.nombre}`, c.faltan !== null && c.faltan <= 0 ? (c.faltan ? cuando(c.faltan) : 'toca hoy') : 'toca por la cantidad de impresiones', '#/impresoras');
    for (const a of I.bajos()) pon('stock', a.hay <= 0 ? -1 : 0, a.hay <= 0 ? `Se acabó: ${a.nombre}` : `Queda poco: ${a.nombre}`, a.hay < 0 ? `Se vendieron ${-a.hay} más de los que había anotados` : a.hay === 0 ? 'No queda ninguno' : `Quedan ${a.hay} ${a.unidad || ''}`.trim(), `#/articulo/${a.id}`);
    return l.sort((a, b) => a.orden - b.orden);
  }
  return {
    avisos,
    inicio(yo) {
      const fac = porCobrar(); const o = { avisos: avisos(yo), facturas: fac.reduce((a, f) => a + f.falta, 0) };
      if (yo.finanzas) { const de = D.deudas(); Object.assign(o, D.mes(hoy().slice(0, 7)), { alquileres: P.lista().reduce((a, p) => a + (p.alquiler?.debe || 0) + p.anteriores.reduce((s, x) => s + x.debe, 0), 0), debo: de.filter((d) => d.sentido === 'debo').reduce((a, d) => a + d.falta, 0), medeben: de.filter((d) => d.sentido === 'medeben').reduce((a, d) => a + d.falta, 0), guardado: D.guardado().reduce((a, g) => a + g.saldo, 0) }); }
      return o;
    },
    cobrar: (yo) => ({ facturas: porCobrar(), alquileres: yo.finanzas ? P.lista().flatMap((p) => [p.alquiler, ...p.anteriores.filter((a) => a.debe > 0)].filter(Boolean).map((a) => ({ ...a, nombre: p.nombre }))) : [], deudas: yo.finanzas ? D.deudas().filter((d) => d.sentido === 'medeben' && d.falta > 0) : [] }),
    // El texto del aviso del teléfono: sin montos, porque se ve con la pantalla bloqueada.
    texto(yo) {
      const a = avisos(yo); if (!a.length) return { titulo: 'Aura Facturas', texto: 'Todo al día.', url: '/' }; const c = (k) => a.filter((x) => x.clase === k).length; const s = (n, u, v) => n && `${n} ${n === 1 ? u : v}`;
      return { titulo: 'Para atender hoy', texto: [s(c('pagar'), 'pago por hacer', 'pagos por hacer'), s(c('cobrar'), 'cobro pendiente', 'cobros pendientes'), s(c('impresora'), 'cuidado de impresora', 'cuidados de impresoras'), s(c('stock'), 'artículo por acabarse', 'artículos por acabarse')].filter(Boolean).join(', '), url: '/' };
    },
  };
};
