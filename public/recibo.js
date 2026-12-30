'use strict';
// Recibo de un pago, con las mismas piezas de la hoja de factura.
(function (g) {
  const H = g.Hoja || require('./hoja'); const NEGRO = '#16223d'; const GRIS = '#56617a';
  // r: { codigo, fecha, monto, filas: [[qué, texto]], cuentas: [[qué, monto, fuerte]], firma }
  function armar(r, n, dis, medir) {
    const D = H.completar(dis); const C = /^#[0-9a-f]{6}$/i.test(D.color) ? D.color : '#1f3f9e'; const P = []; const M = 72; const F = H.W - 72; let y = 64;
    const T = (x, yy, s, v, o = {}) => { v = H.limpiar(v); if (v) P.push({ t: 'txt', x, y: yy, s, v, b: !!o.b, c: o.c || NEGRO, a: o.a || 'i' }); }; const L = (yy) => P.push({ t: 'lin', x1: M, y1: yy, x2: F, y2: yy, c: '#c8d0db', g: 1 });
    const partir = (v, w, s, b) => { const out = []; let l = ''; for (let q of H.limpiar(v).split(/\s+/)) { while (medir(q, s, b) > w && q.length > 1) { let k = q.length - 1; while (k > 1 && medir(q.slice(0, k), s, b) > w) k--; if (l) { out.push(l); l = ''; } out.push(q.slice(0, k)); q = q.slice(k); } const x = l ? `${l} ${q}` : q; if (l && medir(x, s, b) > w) { out.push(l); l = q; } else l = x; } if (l) out.push(l); return out; };
    let z = y; for (const [v, s, o] of [[n.nombre, 22, { b: true }], [n.direccion, 13, { c: GRIS }]]) if (v) for (const l of partir(v, 360, s, o.b)) { z += s * 1.32; T(M, z - 2, s, l, o); }
    T(F, y + 28, 28, 'Recibo de pago', { b: true, c: C, a: 'f' }); T(F, y + 50, 15, `No. ${r.codigo}`, { b: true, a: 'f' }); T(F, y + 70, 13, `Fecha ${H.fecha(r.fecha)}`, { c: GRIS, a: 'f' });
    y = Math.max(z, y + 78) + 20; P.push({ t: 'rect', x: M, y, w: F - M, h: 62, fill: C }); T(M + 18, y + 38, 18, 'Recibimos', { c: '#ffffff', b: true }); T(F - 18, y + 42, 31, H.dinero(r.monto), { c: '#ffffff', b: true, a: 'f' }); y += 78;
    for (const [a, b] of r.filas) { const l = partir(b, F - M - 160, 15, false); if (!l.length) continue; T(M, y + 20, 13, a, { c: GRIS }); l.forEach((v, i) => T(M + 150, y + 20 + i * 20, 15, v)); y += l.length * 20 + 12; L(y); } y += 14;
    for (const [a, b, fuerte] of r.cuentas) { y += fuerte ? 26 : 22; T(F - 290, y, fuerte ? 16 : 14, a, { b: fuerte, c: fuerte ? NEGRO : GRIS }); T(F, y, fuerte ? 18 : 15, H.dinero(b), { b: fuerte, a: 'f' }); }
    y += 86; P.push({ t: 'lin', x1: M, y1: y, x2: M + 260, y2: y, c: NEGRO, g: 1 }); T(M + 130, y + 18, 12, `Recibido por ${r.firma || ''}`.trim(), { a: 'm', c: GRIS });
    return { paginas: [P], letra: D.letra, titulo: 'Recibo de pago' };
  }
  const Recibo = { armar }; if (typeof module !== 'undefined' && module.exports) module.exports = Recibo; else g.Recibo = Recibo;
})(typeof window !== 'undefined' ? window : globalThis);
