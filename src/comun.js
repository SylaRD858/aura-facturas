'use strict';
// Piezas que usan todas las partes: errores para la persona, textos, montos y fechas.
const { masMeses, diaDeCobro } = require('../public/hoja');
class ErrorUsuario extends Error { constructor(m, st = 400) { super(m); this.estado = st; } }
const mal = (m, st) => { throw new ErrorUsuario(m, st); };
const texto = (v, max, renglones = 1) => String(v ?? '').replace(/\r/g, '').split('\n').slice(0, renglones).join('\n').trim().slice(0, max);
const entero = (v, max = 1e12) => { const n = Math.round(Number(v)); return Number.isFinite(n) && Math.abs(n) <= max ? n : mal('Hay un monto que no es válido.'); };
const dia = (v) => (/^\d{4}-\d\d-\d\d$/.test(v || '') && !Number.isNaN(Date.parse(v)) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v ? v : '');
const uno = (v, ops) => (ops.includes(v) ? v : ops[0]);
const masDias = (f, n) => new Date(Date.parse(`${f}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const diasEntre = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
const monto = (v, que = 'Escribe el monto.') => { const n = entero(v || 0); return n > 0 ? n : mal(que); };
const cantidad = (v, que = 'Escribe la cantidad.') => { const n = Math.round(Number(v) * 1000) / 1000; return Number.isFinite(n) && n > 0 && n <= 1e7 ? n : mal(que); };
const r3 = (n) => Math.round(n * 1000) / 1000;
const CADA = ['mes', 'quincena', 'semana', 'trimestre', 'ano', 'unico'];
// La próxima fecha después de f. "d" es el día original: el 31 vuelve al 31 después de febrero.
function avanzar(f, cada, d = +f.slice(8)) {
  const p = f.slice(0, 7);
  if (cada === 'semana') return masDias(f, 7);
  if (cada === 'quincena') { const n = +f.slice(8); const fin = +diaDeCobro(p, 30).slice(8); return n < 15 ? `${p}-15` : n < fin ? diaDeCobro(p, 30) : `${masMeses(p, 1)}-15`; }
  return diaDeCobro(masMeses(p, { mes: 1, trimestre: 3, ano: 12 }[cada] || 1), d);
}
module.exports = { ErrorUsuario, mal, texto, entero, dia, uno, masDias, diasEntre, monto, cantidad, r3, CADA, avanzar };
