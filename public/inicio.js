'use strict';
// Inicio: los botones de todos los días, lo que hay que atender y cómo va el mes.
const campoMonto = (txt, name, v, nota, at = {}) => campo(txt, { name, inputMode: 'decimal', placeholder: '0.00', value: deCentavos(v || 0), ...at }, nota);
const elegir = (txt, name, ops, v, at = {}) => h('label', { class: 'campo' }, txt, h('select', { name, ...at }, ops.map(([k, t]) => h('option', { value: k, selected: String(k) === String(v ?? '') }, t))));
const campoFecha = (txt = 'Fecha', name = 'fecha', v = hoy(), at = {}) => campo(txt, { name, type: 'date', value: v, required: true, ...at });
const repintar = (txt) => { if (txt) avisar(txt); ruta(); };
const cuandoEs = (f) => { const n = Math.round((Date.parse(f) - Date.parse(hoy())) / 864e5); return n < 0 ? `Atrasado ${-n} ${n === -1 ? 'día' : 'días'}` : n === 0 ? 'Hoy' : n === 1 ? 'Mañana' : n <= 7 ? `En ${n} días` : fecha(f); };
const seguro = (titulo, texto, boton, fn) => formulario({ titulo, texto, boton, mal: true, alEnviar: fn });
const waDe = (tel) => { const t = String(tel || '').replace(/\D/g, ''); return t.length === 10 ? `1${t}` : t.length > 10 ? t : ''; };
const enlaceWa = (tel, msj) => `https://wa.me/${waDe(tel)}?text=${encodeURIComponent(msj)}`;

async function verInicio() {
  const d = await api('GET', 'inicio'); const fin = G.yo.finanzas; const deben = d.facturas + (d.alquileres || 0) + (d.medeben || 0);
  const boton = (clase, ic, t, sub, fn) => h('button', { class: `gr ${clase}`, onclick: fn }, ico(ic), h('b', {}, t), h('span', {}, sub));
  const num = (t, v, hr, clase) => h('a', { class: `num ${clase || ''}`, href: hr }, h('span', {}, t), h('b', { class: 'cifra' }, dinero(v)));
  const todos = h('div', { class: 'reg' }); const pinta = (n) => todos.replaceChildren(...d.avisos.slice(0, n).map((a) => h('a', { class: `av con ${a.clase}`, href: a.url }, ico(a.clase, 'r'), h('span', { class: 'crece' }, h('b', {}, a.titulo), h('span', { class: 'sub' }, a.sub)))), ...(d.avisos.length > n ? [h('button', { class: 'av mas', onclick: () => pinta(999) }, `Ver ${d.avisos.length - n} más`)] : [])); pinta(5);
  const mayor = Math.max(d.entro || 0, d.salio || 0, 1); const lado = (t, v, c) => h('a', { href: '#/dinero', class: c }, h('span', {}, t), h('b', { class: 'cifra' }, dinero(v)), h('i', { class: 'riel' }, h('i', { style: `width:${v > 0 ? Math.max(3, v / mayor * 100) : 0}%` })));
  marco('inicio', h('div', { class: 'casa' }, h('header', { class: 'tapa' }, h('div', { class: 'dentro' }, h('h1', {}, `Hola, ${G.yo.nombre.split(' ')[0]}`), fin && h('p', {}, `Así va ${Hoja.nombreMes(hoy().slice(0, 7))}`), fin && h('div', { class: 'mes' }, lado('Entró', d.entro, 'e'), lado('Salió', d.salio, 's')))),
    h('main', { class: 'pag' },
      h('div', { class: 'grandes' }, boton('v', 'vendi', 'Vendí', 'Venta rápida', vendi), boton('c', 'cobre', 'Cobré', 'Alguien me pagó', cobre), fin && boton('g', 'gaste', 'Gasté', 'Compra o pago', gaste), fin && boton('d', 'guardado', 'Guardado', 'Dinero de otros', guardarle)),
      h('div', { class: 'linea par-b' }, h('a', { class: 'b', href: '#/nueva' }, ico('factura'), 'Hacer factura'), h('a', { class: 'b', href: '#/cotizar' }, ico('cotizacion'), 'Hacer cotización')),
      h('section', { class: 'sin' }, h('h2', { class: 'linea' }, 'Para atender', d.avisos.length > 0 && h('span', { class: 'cuenta' }, d.avisos.length)), d.avisos.length ? todos : h('div', { class: 'reg av con listo' }, ico('listo', 'r'), h('span', { class: 'crece' }, h('b', {}, 'Todo al día'), h('span', { class: 'sub' }, 'Aquí salen los pagos que vencen, quien está atrasado, lo que se acaba y las impresoras.')))),
      h('div', { class: 'nums' }, num(fin ? 'Te deben' : 'Facturas por cobrar', deben, fin ? '#/dinero/mecobrar' : '#/facturas'), fin && num('Debes', d.debo, '#/dinero/deudas'), fin && d.guardado > 0 && num('Guardado de otros', d.guardado, '#/dinero/guardado', 'ajeno')))));
}

function vendi() {
  const venden = G.articulos.filter((a) => !a.material && !a.mensual); const ult = guardado.leer('negocio'); let art = null; const total = h('p', { class: 'total cifra' }); const queda = h('small'); const act = activos();
  if (!act.length) { ir('#/negocios'); return; }
  const nom = campo('Qué vendiste', { name: 'nombre', required: true, maxLength: 300, placeholder: 'Escribe o busca', list: 'lista-art', oninput: () => { art = venden.find((a) => norm(a.nombre) === norm(nom.querySelector('input').value)) || null; if (art) { precio.querySelector('input').value = deCentavos(art.precio); if (art.negocio) neg.querySelector('select').value = art.negocio; } pon(); } }); nom.append(queda);
  const cant = campo('Cantidad', { name: 'cant', inputMode: 'decimal', value: 1, required: true, onfocus: (e) => e.target.select(), oninput: () => pon() }); const precio = campoMonto('Precio de cada uno', 'precio', 0, '', { required: true, oninput: () => pon() });
  const pago = campoMonto('Cuánto te pagó', 'abono', 0, 'Si te quedó debiendo, pon solo lo que pagó.', { oninput: () => { tocado = true; } }); let tocado = false; const neg = elegir('Negocio', 'negocio', act.map((n) => [n.id, n.nombre]), act.some((n) => n.id === ult) ? ult : act[0].id);
  const lee = () => ({ c: parseFloat(cant.querySelector('input').value.replace(',', '.')) || 0, p: aCentavos(precio.querySelector('input').value) });
  const pon = () => { const { c, p } = lee(); const t = Math.round(c * p); total.textContent = `Total ${dinero(t)}`; if (!tocado) pago.querySelector('input').value = deCentavos(t); queda.textContent = art?.lleva ? `Quedan ${art.hay}${c > art.hay ? '. No alcanza según lo anotado.' : ''}` : ''; queda.className = art?.lleva && c > art.hay ? 'corto' : ''; };
  const ref = azar(); const cli = campo('Cliente (opcional)', { name: 'cliente', maxLength: 120, list: 'lista-clientes' });
  const dlg = formulario({ titulo: 'Vendí', boton: 'Guardar venta', campos: [nom, h('div', { class: 'dos' }, cant, precio), total, pago, cli, act.length > 1 && neg, h('datalist', { id: 'lista-art' }, venden.map((a) => h('option', { value: a.nombre }, `${dinero(a.precio)}${a.lleva ? `, quedan ${a.hay}` : ''}`)))],
    alEnviar: async (c) => { const x = lee(); if (!x.c) throw new Error('Escribe la cantidad.'); if (!x.p) throw new Error('Escribe el precio.'); const k = G.clientes.find((y) => norm(y.nombre) === norm(c.cliente.value)); const n = +neg.querySelector('select').value; guardado.poner('negocio', n);
      const r = await api('POST', 'factura', { ref, tipo: 'factura', negocio: n, fecha: hoy(), cliente: k || { nombre: c.cliente.value }, lineas: [{ nombre: c.nombre.value, detalle: art?.detalle || '', cant: x.c, precio: x.p, art: art?.id }], abono: aCentavos(c.abono.value) }); G = await api('GET', 'datos'); ruta(); const v = h('div', {}, `Venta guardada en la factura ${numero(r.numero)}. `, h('a', { href: `#/factura/${r.id}`, style: 'color:#ffe27a' }, 'Verla o enviarla')); $('#avisos').replaceChildren(v); setTimeout(() => v.remove(), 9000); } });
  sugerirEn(dlg, cli.querySelector('input')); pon();
}

function pagarFactura(f, luego) {
  formulario({ titulo: `Pago de ${f.cliente}`, texto: `Factura ${numero(f.numero)}. Falta ${dinero(f.falta)}.`, boton: 'Guardar pago', campos: campoMonto('Cuánto pagó', 'monto', f.falta, '', { required: true }), alEnviar: async (c) => { const m = aCentavos(c.monto.value); if (!m) throw new Error('Escribe cuánto pagó.'); if (m > f.falta) throw new Error(`Solo falta ${dinero(f.falta)}.`); await api('POST', `factura/${f.id}/abono`, { abono: f.abono + m, cambiada: f.cambiada }); (luego || (() => repintar('Pago guardado')))(); } });
}
// La lista de quien debe, para escoger quién pagó.
function listaCobrar(d, elegida) {
  const l = [...d.alquileres.map((a) => ({ t: a.inquilino, s: `Alquiler de ${a.nombre}${a.debe ? `. ${a.atrasado ? `Atrasado ${a.dias} ${a.dias === 1 ? 'día' : 'días'}` : `Vence el ${fecha(a.vence)}`}` : '. Está al día'}`, m: a.debe, mal: a.atrasado, fn: () => pagarAlquiler(a) })),
    ...d.facturas.map((f) => ({ t: f.cliente, s: `Factura ${numero(f.numero)}, ${negocioDe(f.negocio)?.nombre || ''}`, m: f.falta, mal: f.vence && f.vence < hoy(), fn: () => pagarFactura(f) })), ...d.deudas.map((x) => ({ t: x.persona, s: `Le presté${x.concepto ? `: ${x.concepto}` : ''}`, m: x.falta, mal: x.proximo && x.proximo < hoy(), fn: () => pagarDeuda(x) }))];
  return (q) => l.filter((x) => norm(`${x.t} ${x.s}`).includes(norm(q))).map((x) => h('button', { type: 'button', class: 'av', onclick: () => { elegida?.(); x.fn(); } }, h('b', {}, x.t), h('span', { class: 'cifra lado-m' }, x.m ? dinero(x.m) : ''), h('span', { class: `sub ${x.mal ? 'corto' : ''}` }, x.s)));
}
async function cobre() {
  await intentar(async () => {
    const d = await api('GET', 'cobrar'); const caja = h('div', { class: 'reg alto' });
    const dlg = ventana((cerrar) => { const filas = listaCobrar(d, cerrar); const pinta = (q) => { const f = filas(q); caja.replaceChildren(...(f.length ? f : [h('p', { class: 'nada' }, q ? 'Nadie coincide.' : 'Nadie tiene pagos pendientes.')])); }; pinta('');
      return h('form', { onsubmit: (e) => e.preventDefault() }, h('h2', {}, '¿Quién pagó?'), h('input', { type: 'search', placeholder: 'Buscar nombre o factura', 'aria-label': 'Buscar', oninput: (e) => pinta(e.target.value) }), caja, h('div', { class: 'pie' }, h('button', { type: 'button', class: 'b', onclick: cerrar }, 'Cancelar'), G.yo.finanzas && h('button', { type: 'button', class: 'b', onclick: () => { cerrar(); otroIngreso(); } }, 'Es otro ingreso'))); }); dlg.focus();
  });
}
const negociosY = (v) => elegir('¿De qué es?', 'negocio', [['', 'Personal o de la casa'], ...activos().map((n) => [n.id, n.nombre])], v);
function otroIngreso() { formulario({ titulo: 'Otro ingreso', boton: 'Guardar', campos: [campoMonto('Cuánto entró', 'monto', 0, '', { required: true }), campo('De dónde vino', { name: 'concepto', required: true, maxLength: 200 }), h('div', { class: 'dos' }, negociosY(), campoFecha())], alEnviar: async (c) => { await api('POST', 'dinero', { tipo: 'entro', monto: aCentavos(c.monto.value), concepto: c.concepto.value, negocio: c.negocio.value, fecha: c.fecha.value }); repintar('Ingreso guardado'); } }); }

async function gaste() {
  await intentar(async () => {
    const d = await api('GET', 'dinero'); let cat = guardado.leer('categoria'); if (!d.categorias.includes(cat)) cat = d.categorias[0]; const cerca = d.fijos.filter((f) => f.faltan <= 10).slice(0, 6); const debo = d.deudas.filter((x) => x.sentido === 'debo' && x.falta > 0).slice(0, 6); const cierra = (fn) => () => { dlg.close(); fn(); };
    const prop = elegir('De cuál propiedad', 'propiedad', [['', 'Ninguna en especial'], ...d.propiedades.map((p) => [p.id, p.nombre])], ''); const verP = () => { prop.hidden = cat !== 'Propiedades' || !d.propiedades.length; }; verP();
    const dlg = formulario({ titulo: 'Gasté', boton: 'Guardar gasto', campos: [(cerca.length > 0 || debo.length > 0) && h('div', { class: 'pila', style: 'gap:6px' }, h('b', { class: 'suave' }, '¿Fue uno de estos?'), h('div', { class: 'linea' }, cerca.map((f) => h('button', { type: 'button', class: 'b chico am', onclick: cierra(() => pagarFijo(f)) }, f.nombre)), debo.map((x) => h('button', { type: 'button', class: 'b chico', onclick: cierra(() => pagarDeuda(x)) }, `Pago a ${x.persona}`)))),
      campoMonto('Cuánto fue', 'monto', 0, '', { required: true }), h('div', {}, h('b', { class: 'campo' }, 'En qué'), segmento(d.categorias.map((x) => [x, x]), cat, (v) => { cat = v; verP(); }, 'seg cat')), prop, campo('Nota (opcional)', { name: 'concepto', maxLength: 200, placeholder: 'Qué compraste o pagaste' }), h('div', { class: 'dos' }, negociosY(), campoFecha()), h('p', { class: 'suave' }, 'Si compraste mercancía, anótala en Inventario con "Entró": suma la existencia y el gasto de una vez.')],
      alEnviar: async (c) => { await api('POST', 'dinero', { tipo: 'salio', monto: aCentavos(c.monto.value), categoria: cat, concepto: c.concepto.value, negocio: c.negocio.value, propiedad: cat === 'Propiedades' ? c.propiedad.value : '', fecha: c.fecha.value }); guardado.poner('categoria', cat); repintar('Gasto guardado'); } });
  });
}
async function guardarle(persona) {
  await intentar(async () => {
    const l = (await api('GET', 'dinero')).guardado; const p0 = persona?.id ? persona.id : l.length ? '' : 'nueva'; let que = 'mete'; const nueva = campo('Nombre', { name: 'nueva', maxLength: 120 }); const sel = elegir('De quién es', 'persona', [['', 'Elige'], ...l.map((g) => [g.id, `${g.persona} (tiene ${dinero(g.saldo)})`]), ['nueva', 'Otra persona…']], p0, { onchange: () => ver() }); const ver = () => { nueva.hidden = sel.querySelector('select').value !== 'nueva'; }; ver();
    formulario({ titulo: 'Dinero guardado', boton: 'Guardar', campos: [segmento([['mete', 'Me dio a guardar'], ['saca', 'Se llevó']], que, (v) => { que = v; }, 'seg tipo'), sel, nueva, campoMonto('Cuánto', 'monto', 0, '', { required: true }), h('div', { class: 'dos' }, campoFecha(), campo('Nota (opcional)', { name: 'nota', maxLength: 200 }))],
      alEnviar: async (c) => { let id = c.persona.value; if (!id) throw new Error('Elige de quién es.'); if (!aCentavos(c.monto.value)) throw new Error('Escribe el monto.'); if (id === 'nueva') { if (que === 'saca') throw new Error('Esa persona todavía no tiene dinero guardado.'); id = (await api('POST', 'guardado', { persona: c.nueva.value })).id; } const r = await api('POST', `guardado/${id}/mover`, { que, monto: aCentavos(c.monto.value), fecha: c.fecha.value, nota: c.nota.value }); repintar(`Guardado. Ahora tiene ${dinero(r.saldo)}`); } });
  });
}

// --- Avisos en este teléfono ---
const deB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const suscrito = async () => { try { return await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription() || null; } catch { return null; } };
async function quitarAvisos() { const s = await suscrito(); if (!s) return; await api('DELETE', 'aviso', { endpoint: s.endpoint }).catch(() => {}); await s.unsubscribe().catch(() => {}); }
function tarjetaAvisos() {
  const caja = h('section', { class: 'hoja-c pila' }); const hay = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; const iphone = /iPhone|iPad/.test(navigator.userAgent);
  const pinta = async () => { const s = hay ? await suscrito() : null; caja.replaceChildren(h('h2', {}, 'Avisos en este teléfono'), h('p', { class: 'suave' }, 'Cada mañana te dice si hay pagos, cobros, artículos por acabarse o impresoras que atender. No muestra montos.'),
    !hay ? h('p', { class: 'nota' }, iphone ? 'En iPhone, primero agrega la app a la pantalla de inicio (Compartir, Agregar a inicio) y ábrela desde ahí.' : 'Este navegador no permite avisos. Prueba con Chrome.') : h('div', { class: 'linea' }, s ? [h('button', { class: 'b', onclick: (e) => intentar(async () => { const r = await api('POST', 'avisoprueba'); avisar(r.enviados ? 'Aviso enviado. Debe llegar en unos segundos.' : 'No salió. Apaga los avisos y actívalos otra vez.', !r.enviados); }, e.currentTarget) }, 'Probar'), h('button', { class: 'texto mal', onclick: (e) => intentar(async () => { await quitarAvisos(); await pinta(); avisar('Avisos apagados en este teléfono'); }, e.currentTarget) }, 'Apagar')]
      : h('button', { class: 'b am', onclick: (e) => intentar(async () => { if (await Notification.requestPermission() !== 'granted') throw new Error('El teléfono no dio permiso. Actívalo en los ajustes del navegador para esta página.'); const { llave } = await api('GET', 'avisos'); const reg = await navigator.serviceWorker.ready; let q; try { q = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: deB64(llave) }); } catch { throw new Error('El navegador no pudo activar los avisos. Inténtalo otra vez.'); } await api('POST', 'aviso', { endpoint: q.endpoint }); await pinta(); avisar('Avisos activados'); }, e.currentTarget) }, 'Activar avisos'))); }; pinta(); return caja;
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
