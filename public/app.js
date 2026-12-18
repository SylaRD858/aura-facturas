'use strict';
const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const { dinero, numero, fecha, calcular } = Hoja;
let G = null; // negocios, artículos, clientes, diseño general, próximo número
let sucio = false; // hay cambios sin guardar

// Construye elementos sin meter textos de la persona como HTML.
function h(tag, at, ...hijos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(at || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k in e && !['list', 'form', 'type'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...hijos.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
async function api(met, ruta, datos) {
  let r; const crudo = datos instanceof Blob;
  try { r = await fetch(`/api/${ruta}`, { method: met, headers: datos && !crudo ? { 'Content-Type': 'application/json' } : {}, body: datos ? (crudo ? datos : JSON.stringify(datos)) : undefined }); } catch { throw new Error('No hay conexión. Revisa tu internet e inténtalo otra vez.'); }
  const j = await r.json().catch(() => ({ error: 'El servidor no respondió bien. Inténtalo otra vez.' }));
  if (r.status === 401 && !['entrar', 'inicio'].includes(ruta)) { puerta(); throw new Error('Tu sesión terminó. Entra otra vez.'); }
  if (!r.ok) throw new Error(j.error || 'El servidor no respondió bien. Inténtalo otra vez.');
  return j;
}
function avisar(txt, mal) { const d = h('div', { class: mal ? 'mal' : '' }, txt); $('#avisos').replaceChildren(d); setTimeout(() => d.remove(), mal ? 8000 : 3500); }
async function intentar(fn, boton) {
  if (boton) boton.disabled = true;
  try { return await fn(); } catch (e) { avisar(e.message, true); return undefined; } finally { if (boton) boton.disabled = false; }
}
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const aCentavos = (s) => Math.round((parseFloat(String(s).replace(/[^\d.]/g, '')) || 0) * 100);
const deCentavos = (c) => (c ? (c % 100 ? (c / 100).toFixed(2) : String(c / 100)) : '');
const negocioDe = (id) => G.negocios.find((n) => n.id === id);
const activos = () => G.negocios.filter((n) => !n.quitado);
const logoDe = (n) => (n?.logo ? n.logoLocal || `/api/negocio/${n.id}/logo?v=${n.logo.v}` : '');
const disenoDe = (n) => n?.diseno || G.diseno;
const guardado = { leer(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, poner(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin espacio */ } } };

// --- Piezas ---
function ventana(armar) {
  const d = h('dialog'); d.append(armar(() => d.close()));
  d.addEventListener('close', () => d.remove()); d.addEventListener('mousedown', (e) => { if (e.target === d) d.close(); });
  document.body.append(d); d.showModal(); return d;
}
function formulario({ titulo, texto, campos, boton, mal, alEnviar }) {
  return ventana((cerrar) => {
    const err = h('p', { class: 'error', role: 'alert' }); const ok = h('button', { class: `b ${mal ? 'mal' : 'p'}` }, boton);
    return h('form', { onsubmit: async (e) => {
      e.preventDefault(); ok.disabled = true; err.textContent = '';
      try { if ((await alEnviar(e.target.elements)) !== false) cerrar(); } catch (x) { err.textContent = x.message; } finally { ok.disabled = false; }
    } }, h('h2', {}, titulo), texto && h('p', {}, texto), campos, err, h('div', { class: 'pie' }, h('button', { type: 'button', class: 'b', onclick: cerrar }, 'Cancelar'), ok));
  });
}
const campo = (txt, at, nota) => h('label', { class: 'campo' }, txt, h('input', { type: 'text', autocomplete: 'off', ...at }), nota && h('small', {}, nota));
const area = (txt, at, nota) => h('label', { class: 'campo' }, txt, h('textarea', { rows: 3, ...at }), nota && h('small', {}, nota));
const casilla = (txt, si, fn) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: si, onchange: (e) => fn(e.target.checked) }), txt);
function segmento(ops, actual, fn, clase = 'seg') {
  const d = h('div', { class: clase });
  for (const [v, txt] of ops) d.append(h('button', { type: 'button', 'aria-pressed': String(v === actual), onclick: (e) => { for (const b of d.children) b.setAttribute('aria-pressed', 'false'); e.currentTarget.setAttribute('aria-pressed', 'true'); fn(v); } }, txt));
  return d;
}
// Lista de sugerencias debajo de un campo de texto.
function sugerir(input, buscar, elegir) {
  let caja = null; let ops = []; let i = -1;
  const cerrar = () => { caja?.remove(); caja = null; i = -1; };
  const marcar = () => { [...caja.children].forEach((b, k) => b.setAttribute('aria-selected', String(k === i))); caja.children[i]?.scrollIntoView({ block: 'nearest' }); };
  const abrir = () => {
    cerrar(); ops = buscar(input.value).slice(0, 8); if (!ops.length) return;
    caja = h('div', { class: 'sug' }, ops.map((o) => h('button', { type: 'button', tabIndex: -1, onpointerdown: (e) => e.preventDefault(), onclick: () => { cerrar(); elegir(o); } }, h('span', {}, o.nombre), h('span', { class: 'suave cifra' }, o.lado || ''))));
    const r = input.getBoundingClientRect(); document.body.append(caja);
    caja.style.cssText = `left:${r.left + scrollX}px;top:${r.bottom + scrollY + 2}px;width:${Math.max(r.width, 260)}px`;
  };
  input.addEventListener('input', abrir); input.addEventListener('focus', abrir); input.addEventListener('blur', cerrar);
  input.addEventListener('keydown', (e) => {
    if (!caja) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); i = (i + (e.key === 'ArrowDown' ? 1 : -1) + ops.length) % ops.length; marcar(); }
    else if (e.key === 'Enter' && i >= 0) { e.preventDefault(); e.stopImmediatePropagation(); const o = ops[i]; cerrar(); elegir(o); } else if (e.key === 'Escape') cerrar();
  });
}
async function copiar(txt) {
  try { await navigator.clipboard.writeText(txt); } catch { const t = h('textarea', { value: txt, style: 'position:fixed;opacity:0' }); ($('dialog[open]') || document.body).append(t); t.select(); document.execCommand('copy'); t.remove(); }
  avisar('Enlace copiado');
}
// Dibuja la hoja en la vista previa; si llegan varios cambios seguidos solo pinta el último.
function previa() {
  const caja = h('div', { class: 'hojas' }); let vez = 0; let reloj;
  return { caja, pintar(f, n) { clearTimeout(reloj); reloj = setTimeout(async () => { const v = ++vez; const d = await Hoja.dibujar(f, n, disenoDe(n)); if (v === vez) caja.innerHTML = Hoja.svg(d, logoDe(n)); }, caja.innerHTML ? 90 : 0); } };
}

// --- Entrada ---
async function puerta() {
  document.querySelectorAll('dialog').forEach((d) => d.close());
  const s = await fetch('/api/estado').then((r) => r.json()).catch(() => null);
  if (!s) { app.replaceChildren(h('div', { class: 'puerta' }, h('form', {}, h('h1', {}, 'Sin conexión'), h('p', {}, 'Revisa tu internet y recarga la página.')))); return; }
  if (s.dentro) { await entrar(); return; }
  const codigo = /codigo=(\w+)/.exec(location.hash)?.[1] || '';
  const err = h('p', { class: 'error', role: 'alert' }); const boton = h('button', { class: 'b p' }, s.configurado ? 'Entrar' : 'Crear clave y entrar');
  const f = h('form', { onsubmit: async (e) => {
    e.preventDefault(); err.textContent = ''; const c = f.elements;
    if (!s.configurado && c.clave.value !== c.otra.value) { err.textContent = 'Las dos claves no son iguales.'; return; }
    boton.disabled = true;
    try { await api('POST', s.configurado ? 'entrar' : 'inicio', { clave: c.clave.value, codigo: c.codigo?.value }); if (codigo) history.replaceState(null, '', '/'); await entrar(); } catch (x) { err.textContent = x.message; boton.disabled = false; }
  } }, h('img', { src: '/logo.svg', alt: '' }), h('h1', {}, s.configurado ? 'Aura Facturas' : 'Crea la clave'),
  !s.configurado && h('p', { class: 'suave' }, 'Es una sola clave para los dos. Usa una que no tengas en otro sitio.'),
  !s.configurado && campo('Código de instalación', { name: 'codigo', value: codigo, required: true, inputMode: 'numeric' }),
  h('input', { type: 'text', name: 'usuario', value: 'aura-facturas', autocomplete: 'username', hidden: true }),
  campo('Clave', { type: 'password', name: 'clave', required: true, autocomplete: s.configurado ? 'current-password' : 'new-password' }, !s.configurado && 'Al menos 8 caracteres.'),
  !s.configurado && campo('Repite la clave', { type: 'password', name: 'otra', required: true, autocomplete: 'new-password' }), err, boton);
  app.replaceChildren(h('div', { class: 'puerta' }, f)); f.elements.clave.focus();
}
async function entrar() { G = await api('GET', 'datos'); ruta(); }

function marco(actual, contenido, editando) {
  const a = (hr, txt, k, c) => h('a', { href: hr, class: c || '', 'aria-current': k === actual ? 'page' : null }, txt);
  app.replaceChildren(h('div', { class: `marco ${editando ? 'editando' : ''}` },
    h('nav', { class: 'barra' }, h('img', { src: '/logo.svg', alt: '' }), a('#/', 'Facturas', 'facturas'), a('#/articulos', 'Artículos', 'articulos'), a('#/negocios', 'Negocios', 'negocios'), a('#/ajustes', 'Ajustes', 'ajustes'), a('#/nueva', 'Nueva', 'nueva', 'nueva')),
    contenido));
  scrollTo(0, 0);
}
let rutaActual = '';
function ruta() {
  if (!G) { puerta(); return; }
  if (sucio && location.hash !== rutaActual) {
    if (!confirm('Hay cambios sin guardar. ¿Salir sin guardarlos?')) { history.replaceState(null, '', rutaActual || '#/'); return; }
  }
  sucio = false; rutaActual = location.hash; document.querySelectorAll('dialog').forEach((d) => d.close()); document.querySelectorAll('.sug').forEach((d) => d.remove());
  const [, a, b] = location.hash.split('/');
  const ir = { '': verLista, nueva: () => editor(null, b ? +b : 0), editar: () => abrirFactura(+b, true), factura: () => abrirFactura(+b), articulos: verArticulos, negocios: verNegocios, negocio: () => editarNegocio(b === 'nuevo' ? null : negocioDe(+b)), diseno: () => editarNegocio('general'), ajustes: verAjustes }[a || ''] || verLista;
  intentar(async () => ir());
}
addEventListener('hashchange', ruta);
addEventListener('beforeunload', (e) => { if (sucio) e.preventDefault(); });
const ir = (hsh) => { sucio = false; if (location.hash === hsh) ruta(); else location.hash = hsh; };

// --- Facturas ---
const filtro = { q: '', negocio: '', estado: '' };
const MARCA = { pendiente: 'Pendiente', abonada: 'Abonada', pagada: 'Pagada', anulada: 'Anulada' };
async function verLista() {
  const reg = h('div', { class: 'reg' }); const res = h('p', { class: 'suave', 'aria-live': 'polite' }); const mas = h('button', { class: 'b', hidden: true, onclick: () => cargar(true) }, 'Ver más'); let n = 0; let vez = 0;
  const cargar = (seguir) => intentar(async () => {
    const v = ++vez; if (!seguir) n = 0;
    const r = await api('GET', `facturas?${new URLSearchParams({ ...filtro, desde: n })}`); if (v !== vez) return;
    const filas = r.facturas.map((f) => h('a', { class: 'f', href: `#/factura/${f.id}` }, h('span', { class: 'n cifra' }, numero(f.numero)),
      h('span', { class: 'q' }, h('b', {}, f.cliente || f.primero), h('span', { class: 'sub' }, `${negocioDe(f.negocio)?.nombre || ''}${f.cliente ? `, ${f.primero}` : ''}`)),
      h('span', { class: 'fe cifra' }, fecha(f.fecha)), h('span', { class: 't cifra' }, dinero(f.total)), h('span', { class: 'e' }, h('span', { class: `m ${f.estado}` }, MARCA[f.estado]))));
    const algo = filtro.q || filtro.negocio || filtro.estado;
    if (!seguir) reg.replaceChildren(...(filas.length ? filas : [h('div', { class: 'vacio' }, h('h2', {}, algo ? 'Ninguna factura coincide' : 'Todavía no hay facturas'), h('p', { class: 'suave' }, algo ? 'Prueba con otro nombre, número o filtro.' : 'Completa los datos de tus negocios y haz la primera.'), !algo && h('div', { class: 'linea' }, h('a', { class: 'b', href: '#/negocios' }, 'Completar negocios'), h('a', { class: 'b p', href: '#/nueva' }, 'Hacer factura')))]));
    else reg.append(...filas);
    n += filas.length; mas.hidden = n >= r.n;
    res.textContent = r.n ? `${r.n} ${r.n === 1 ? 'factura' : 'facturas'} por ${dinero(r.total)}. Falta por cobrar ${dinero(r.falta)}.` : '';
  });
  let reloj; const sel = (k, ops, et) => h('select', { 'aria-label': et, onchange: (e) => { filtro[k] = e.target.value; cargar(); } }, ops.map(([v, t]) => h('option', { value: v, selected: String(v) === String(filtro[k]) }, t)));
  marco('facturas', h('main', { class: 'pag' }, h('div', { class: 'linea entre' }, h('h1', {}, 'Facturas'), res),
    h('div', { class: 'filtros' }, h('input', { type: 'search', placeholder: 'Buscar cliente, número, teléfono o artículo', 'aria-label': 'Buscar', value: filtro.q, oninput: (e) => { filtro.q = e.target.value; clearTimeout(reloj); reloj = setTimeout(cargar, 250); } }),
      sel('negocio', [['', 'Todos los negocios'], ...G.negocios.map((x) => [x.id, x.nombre])], 'Negocio'), sel('estado', [['', 'Todas'], ['pendientes', 'Por cobrar'], ['pagadas', 'Pagadas'], ['anuladas', 'Anuladas']], 'Estado')), reg, mas));
  await cargar();
}

const azar = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('');
async function editor(f, copiaDe) {
  if (!activos().length) { marco('nueva', h('main', { class: 'pag estrecha' }, h('div', { class: 'reg vacio' }, h('h2', {}, 'Primero agrega un negocio'), h('a', { class: 'b p', href: '#/negocio/nuevo' }, 'Agregar negocio')))); return; }
  const nueva = !f; const vacia = () => ({ nombre: '', detalle: '', cant: 1, precio: 0 });
  if (nueva) {
    const b = !copiaDe && guardado.leer('borrador');
    if (b?.lineas) { f = { ...b, recuperado: true }; } else {
      const ult = guardado.leer('negocio');
      f = { ref: azar(), negocio: activos().some((n) => n.id === ult) ? ult : activos()[0].id, fecha: hoy(), vence: '', cliente: {}, lineas: [vacia()], descuento: { tipo: 'monto', valor: 0 }, itbis: 0, abono: 0, nota: '' };
      if (copiaDe) { const o = await api('GET', `factura/${copiaDe}`); Object.assign(f, { cliente: o.cliente, lineas: o.lineas, descuento: o.descuento, itbis: o.itbis, nota: o.nota }); if (activos().some((n) => n.id === o.negocio)) f.negocio = o.negocio; }
    }
    f.cliente ||= {}; if (!activos().some((n) => n.id === f.negocio)) f.negocio = activos()[0].id;
  }
  const V = previa(); const tot = h('div', { class: 'tot cifra' }); const cajaL = h('div', { class: 'lineas' });
  const cambio = (real = true) => {
    if (real) { if (nueva) { const { recuperado, ...x } = f; guardado.poner('borrador', x); } else sucio = true; } // la nueva se guarda sola en este equipo
    const t = calcular(f); tot.replaceChildren(dinero(t.total), h('small', {}, t.abono ? `Balance ${dinero(t.balance)}` : 'Total'));
    V.pintar({ ...f, numero: nueva ? G.siguiente : f.numero }, negocioDe(f.negocio));
  };
  function lineas(foco) {
    const filas = f.lineas.map((l, i) => {
      const imp = h('span', { class: 'imp cifra' }); const pon = () => { imp.textContent = dinero(Math.round((+l.cant || 0) * l.precio)); };
      const nom = h('input', { class: 'nom', value: l.nombre, placeholder: 'Escribe o busca un artículo', 'aria-label': 'Artículo', maxLength: 300, autocomplete: 'off', oninput: (e) => { l.nombre = e.target.value; extra(); cambio(); } });
      const cant = h('input', { class: 'cifra', value: l.cant, inputMode: 'decimal', 'aria-label': 'Cantidad', onfocus: (e) => e.target.select(), oninput: (e) => { l.cant = parseFloat(e.target.value.replace(',', '.')) || 0; pon(); cambio(); } });
      const pre = h('input', { class: 'cifra', value: deCentavos(l.precio), placeholder: '0.00', inputMode: 'decimal', 'aria-label': 'Precio', onfocus: (e) => e.target.select(), oninput: (e) => { l.precio = aCentavos(e.target.value); pon(); extra(); cambio(); } });
      const det = h('textarea', { rows: 2, value: l.detalle, placeholder: 'Medidas, colores, horas, lugar…', 'aria-label': 'Detalle', maxLength: 1000, hidden: !l.detalle, oninput: (e) => { l.detalle = e.target.value; cambio(); } });
      const bDet = h('button', { type: 'button', class: 'texto', hidden: !!l.detalle, onclick: () => { det.hidden = false; bDet.hidden = true; det.focus(); } }, 'Agregar detalle');
      const bArt = h('button', { type: 'button', class: 'texto', onclick: (e) => intentar(async () => { const a = await api('POST', 'articulo', { nombre: l.nombre, detalle: l.detalle, precio: l.precio, negocio: f.negocio }); G.articulos.push(a); extra(); avisar('Guardado en artículos'); }, e.target) }, 'Guardar en artículos');
      const extra = () => { bArt.hidden = !l.nombre.trim() || G.articulos.some((a) => norm(a.nombre) === norm(l.nombre.trim())); };
      sugerir(nom, (txt) => { const p = norm(txt).split(/\s+/).filter(Boolean); return G.articulos.filter((a) => (!a.negocio || a.negocio === f.negocio) && p.every((x) => norm(a.nombre).includes(x)) && !(a.nombre === txt && a.precio === l.precio)).map((a) => ({ ...a, lado: dinero(a.precio) })); },
        (a) => { Object.assign(l, { nombre: a.nombre, detalle: a.detalle, precio: a.precio }); lineas([i, 'cant']); cambio(); });
      const sig = (e) => { if (e.key !== 'Enter') return; e.preventDefault(); if (i === f.lineas.length - 1) { if (l.nombre.trim()) { f.lineas.push(vacia()); lineas([i + 1, 'nom']); cambio(); } } else cajaL.querySelectorAll('.nom')[i + 1].focus(); };
      nom.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); cant.focus(); } }); cant.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pre.focus(); } }); pre.addEventListener('keydown', sig);
      pon(); extra(); if (foco?.[0] === i) setTimeout(() => (foco[1] === 'cant' ? cant : nom).focus());
      return h('div', { class: 'l' }, nom, cant, pre, imp, h('button', { type: 'button', class: 'x', title: 'Quitar', 'aria-label': `Quitar ${l.nombre || 'línea'}`, onclick: () => { f.lineas.splice(i, 1); if (!f.lineas.length) f.lineas.push(vacia()); lineas(); cambio(); } }, '×'), h('div', { class: 'mas' }, bDet, bArt), det);
    });
    cajaL.replaceChildren(h('div', { class: 'l tit' }, h('span', {}, 'Artículo'), h('span', {}, 'Cantidad'), h('span', {}, 'Precio'), h('span', { class: 'der' }, 'Importe'), h('span')), ...filas);
  }
  lineas();
  const c = f.cliente; const ci = {}; const cc = (k, txt, at) => campo(txt, { value: c[k] || '', ...at, oninput: (e) => { c[k] = e.target.value; cambio(); } });
  for (const [k, txt, at] of [['nombre', 'Cliente', { maxLength: 120, placeholder: 'Nombre o empresa' }], ['telefono', 'Teléfono', { inputMode: 'tel', maxLength: 40 }], ['rnc', 'RNC o cédula', { maxLength: 30 }], ['correo', 'Correo', { inputMode: 'email', maxLength: 100 }], ['direccion', 'Dirección', { maxLength: 200 }]]) ci[k] = cc(k, txt, at);
  sugerir($('input', ci.nombre), (txt) => { const p = norm(txt); return p ? G.clientes.filter((x) => norm(x.nombre).includes(p) && x.nombre !== txt).map((x) => ({ ...x, lado: x.telefono })) : []; },
    (x) => { for (const k of Object.keys(ci)) { c[k] = x[k] || ''; $('input', ci[k]).value = c[k]; } if (c.rnc || c.correo || c.direccion) masC.open = true; cambio(); });
  const masC = h('details', { open: !!(c.rnc || c.correo || c.direccion) }, h('summary', { class: 'texto' }, 'Más datos del cliente'), h('div', { class: 'pila', style: 'margin-top:8px' }, h('div', { class: 'dos' }, ci.rnc, ci.correo), ci.direccion));
  const valDes = h('input', { class: 'cifra', inputMode: 'decimal', placeholder: '0', 'aria-label': 'Descuento', oninput: () => leerDes() }); const ponDes = () => { valDes.value = f.descuento.tipo === 'pct' ? f.descuento.valor || '' : deCentavos(f.descuento.valor); }; ponDes();
  const leerDes = () => { f.descuento.valor = f.descuento.tipo === 'pct' ? Math.min(100, parseFloat(valDes.value) || 0) : aCentavos(valDes.value); cambio(); };

  const guardar = (luego) => async (e) => intentar(async () => {
    const d = { ...f, lineas: f.lineas.filter((l) => l.nombre.trim() || l.precio || l.detalle) };
    const r = nueva ? await api('POST', 'factura', d) : await api('PUT', `factura/${f.id}`, d);
    if (nueva) guardado.poner('borrador', null); guardado.poner('negocio', f.negocio); sucio = false; G = await api('GET', 'datos'); alAbrir = luego; avisar(`Factura ${numero(r.numero)} guardada`); ir(`#/factura/${r.id}`);
  }, e.currentTarget);
  const negs = activos().concat(activos().some((n) => n.id === f.negocio) ? [] : [negocioDe(f.negocio)]);
  const taller = h('main', { class: 'taller' },
    h('div', { class: 'lado' },
      h('div', { class: 'linea entre' }, h('h1', {}, nueva ? 'Nueva factura ' : 'Cambiar factura ', h('span', { class: 'cifra', style: 'color:var(--numero)' }, numero(nueva ? G.siguiente : f.numero))), h('a', { class: 'b chico', href: nueva ? '#/' : `#/factura/${f.id}` }, 'Salir')),
      f.recuperado && h('div', { class: 'linea entre' }, h('span', { class: 'suave' }, 'Seguimos con la que dejaste empezada.'), h('button', { class: 'texto', onclick: () => { guardado.poner('borrador', null); ir('#/nueva'); } }, 'Empezar en blanco')),
      segmento(negs.map((n) => [n.id, [n.logo && h('img', { src: logoDe(n), alt: '' }), h('span', {}, n.nombre)]]), f.negocio, (v) => { f.negocio = v; cambio(); }, 'negs'),
      h('section', { class: 'hoja-c pila' }, h('div', { class: 'dos' }, ci.nombre, ci.telefono), masC, h('div', { class: 'dos' }, campo('Fecha', { type: 'date', value: f.fecha, oninput: (e) => { f.fecha = e.target.value; cambio(); } }), campo('Vence (opcional)', { type: 'date', value: f.vence, oninput: (e) => { f.vence = e.target.value; cambio(); } }))),
      h('section', { class: 'pila' }, cajaL, h('div', {}, h('button', { class: 'b', onclick: () => { f.lineas.push(vacia()); lineas([f.lineas.length - 1, 'nom']); cambio(); } }, 'Agregar línea'))),
      h('section', { class: 'hoja-c pila' },
        h('div', { class: 'dos' }, h('label', { class: 'campo' }, 'Descuento', h('div', { class: 'par con' }, valDes, h('select', { 'aria-label': 'Tipo de descuento', onchange: (e) => { f.descuento = { tipo: e.target.value, valor: 0 }; ponDes(); cambio(); } }, h('option', { value: 'monto', selected: f.descuento.tipo !== 'pct' }, 'RD$'), h('option', { value: 'pct', selected: f.descuento.tipo === 'pct' }, '%')))),
          campo('Abono recibido', { value: deCentavos(f.abono), inputMode: 'decimal', placeholder: '0.00', oninput: (e) => { f.abono = aCentavos(e.target.value); cambio(); } })),
        casilla('Sumar ITBIS (18%)', !!f.itbis, (v) => { f.itbis = v ? 18 : 0; cambio(); }),
        area('Nota para el cliente', { value: f.nota, maxLength: 1000, oninput: (e) => { f.nota = e.target.value; cambio(); } }))),
    h('div', { class: 'vista' }, V.caja),
    h('div', { class: 'cierre' }, tot, h('button', { class: 'b solo-movil', onclick: (e) => { const v = taller.classList.toggle('ver'); e.currentTarget.textContent = v ? 'Editar' : 'Ver'; scrollTo(0, 0); } }, 'Ver'),
      h('button', { class: 'b solo-pc', onclick: guardar('imprimir') }, 'Guardar e imprimir'), h('button', { class: 'b solo-pc', onclick: guardar('enviar') }, 'Guardar y enviar'), h('button', { class: 'b p', onclick: guardar() }, 'Guardar')));
  marco('nueva', taller, true); cambio(false);
}

let alAbrir = null;
async function abrirFactura(id, editar) {
  let f = await api('GET', `factura/${id}`);
  if (editar) { await editor(f); return; }
  const luego = alAbrir; alAbrir = null;
  const n = negocioDe(f.negocio); const d = await Hoja.dibujar(f, n, disenoDe(n)); const nombre = Hoja.nombreArchivo(f, n, d); let archivo;
  const pdf = () => (archivo ||= Hoja.pdf(d, logoDe(n), nombre).catch((e) => { archivo = null; throw e; }));
  const imprimir = () => Hoja.imprimir(d, logoDe(n), nombre); const recargar = () => abrirFactura(id);
  const abonar = (abono) => api('POST', `factura/${id}/abono`, { abono, cambiada: f.cambiada });
  const falta = f.total - f.abono;
  const pago = () => formulario({ titulo: 'Registrar pago', texto: `Falta ${dinero(falta)}.`, boton: 'Guardar pago', campos: campo('Cuánto pagó ahora', { name: 'monto', inputMode: 'decimal', required: true, value: deCentavos(falta) }),
    alEnviar: async (c) => { const m = aCentavos(c.monto.value); if (!m) throw new Error('Escribe cuánto pagó.'); if (m > falta) throw new Error(`Solo falta ${dinero(falta)}.`); await abonar(f.abono + m); avisar('Pago guardado'); recargar(); } });
  const corregir = () => formulario({ titulo: 'Corregir lo pagado', texto: `El total de la factura es ${dinero(f.total)}.`, boton: 'Guardar', campos: campo('Pagado en total', { name: 'monto', inputMode: 'decimal', value: deCentavos(f.abono), placeholder: '0.00' }), alEnviar: async (c) => { await abonar(aCentavos(c.monto.value)); recargar(); } });
  marco('facturas', h('main', { class: 'pag' },
    h('div', { class: 'linea entre' }, h('h1', {}, `${d.titulo} `, h('span', { class: 'cifra', style: 'color:var(--numero)' }, numero(f.numero)), ' ', h('span', { class: `m ${f.estado}`, style: 'vertical-align:4px' }, MARCA[f.estado])), h('a', { class: 'b chico', href: '#/' }, 'Volver')),
    h('div', { class: 'linea' }, h('button', { class: 'b p', onclick: () => enviar(f, n, d, pdf) }, 'Enviar'), h('button', { class: 'b', onclick: (e) => intentar(imprimir, e.currentTarget) }, 'Imprimir'), h('button', { class: 'b', onclick: (e) => intentar(async () => Hoja.bajar(await pdf()), e.currentTarget) }, 'Descargar PDF'),
      !f.anulada && falta > 0 && h('button', { class: 'b', onclick: pago }, 'Registrar pago'), !f.anulada && h('a', { class: 'b', href: `#/editar/${id}` }, 'Cambiar'), h('a', { class: 'b', href: `#/nueva/${id}` }, 'Duplicar')),
    h('div', { class: 'hojas', innerHTML: Hoja.svg(d, logoDe(n)) }),
    h('div', { class: 'linea', style: 'gap:22px' }, !f.anulada && f.abono > 0 && h('button', { class: 'texto', onclick: corregir }, 'Corregir lo pagado'),
      !f.anulada && h('button', { class: 'texto mal', onclick: () => formulario({ titulo: `Anular la factura ${numero(f.numero)}`, texto: 'Deja de contar en los totales y sale marcada como ANULADA. Puedes recuperarla después.', boton: 'Anular factura', mal: true, alEnviar: async () => { await api('POST', `factura/${id}/anular`); recargar(); } }) }, 'Anular factura'),
      f.anulada && h('button', { class: 'texto', onclick: (e) => intentar(async () => { await api('POST', `factura/${id}/recuperar`); recargar(); }, e.target) }, 'Recuperar factura'),
      f.anulada && h('button', { class: 'texto mal', onclick: () => formulario({ titulo: `Borrar la factura ${numero(f.numero)}`, texto: 'Se borra para siempre. Si es la última, su número se vuelve a usar.', boton: 'Borrar para siempre', mal: true, alEnviar: async () => { await api('DELETE', `factura/${id}`); G = await api('GET', 'datos'); ir('#/'); } }) }, 'Borrar para siempre'))));
  if (luego === 'imprimir') intentar(imprimir); if (luego === 'enviar') enviar(f, n, d, pdf);
}

async function enviar(f, n, d, pdf) {
  let url;
  // El enlace y el PDF se preparan al abrir: el teléfono solo deja compartir justo al tocar el botón.
  const enlace = api('POST', `factura/${f.id}/enlace`).then((r) => { url = `${location.origin}/f/${r.token}`; return url; });
  const tel = (f.cliente.telefono || '').split(/[\/,;]|\s[oy]\s/)[0].replace(/\D/g, ''); const wa = tel.length === 10 ? `1${tel}` : tel.length > 10 ? tel : '';
  const falta = f.total - f.abono; const t = d.titulo.toLowerCase();
  const msj = () => `Hola${f.cliente.nombre ? ` ${f.cliente.nombre}` : ''}, aquí está su ${t} No. ${numero(f.numero)} de ${n.nombre} por ${dinero(f.total)}${f.abono > 0 && falta > 0 ? ` (balance ${dinero(falta)})` : ''}.\n${url}`;
  const err = h('p', { class: 'error', role: 'alert' });
  const comp = h('button', { type: 'button', class: 'b p', disabled: true }, 'Preparando el PDF…');
  const bWa = h('a', { class: 'b', target: '_blank', rel: 'noopener', 'aria-disabled': 'true' }, wa ? `WhatsApp a ${f.cliente.telefono}` : 'WhatsApp con enlace'); const bCo = h('a', { class: 'b' }, f.cliente.correo ? `Correo a ${f.cliente.correo}` : 'Correo'); const bCop = h('button', { type: 'button', class: 'b', disabled: true, onclick: () => copiar(url) }, 'Copiar enlace');
  const dlg = ventana((cerrar) => h('form', { onsubmit: (e) => e.preventDefault() }, h('h2', {}, `Enviar ${t} ${numero(f.numero)}`),
    h('div', { class: 'envios' }, comp, bWa, bCo, bCop), h('p', { class: 'suave' }, 'WhatsApp y correo llevan un enlace donde el cliente ve, imprime o descarga esta factura, sin clave.'), err, h('div', { class: 'pie' }, h('button', { type: 'button', class: 'b', onclick: cerrar }, 'Cerrar'))));
  enlace.then(() => { bWa.href = `https://wa.me/${wa}?text=${encodeURIComponent(msj())}`; bWa.removeAttribute('aria-disabled'); bCo.href = `mailto:${encodeURIComponent(f.cliente.correo || '')}?subject=${encodeURIComponent(`${d.titulo} No. ${numero(f.numero)} de ${n.nombre}`)}&body=${encodeURIComponent(msj())}`; bCop.disabled = false; }).catch((e) => { err.textContent = e.message; });
  try {
    const a = await pdf(); if (!dlg.isConnected) return;
    const puede = navigator.canShare?.({ files: [a] }); comp.disabled = false; comp.textContent = puede ? 'Compartir el PDF' : 'Descargar el PDF';
    comp.onclick = () => (puede ? navigator.share({ files: [a], title: a.name }).catch((e) => { if (e.name !== 'AbortError') { Hoja.bajar(a); } }) : Hoja.bajar(a));
  } catch (e) { comp.textContent = 'PDF no disponible'; err.textContent = e.message; }
}

// --- Artículos ---
function verArticulos() {
  let q = ''; const reg = h('div', { class: 'reg' });
  const editar = (a) => formulario({ titulo: a ? 'Cambiar artículo' : 'Agregar artículo', boton: 'Guardar artículo',
    campos: [campo('Nombre', { name: 'nombre', value: a?.nombre || '', required: true, maxLength: 300 }), campo('Precio (RD$)', { name: 'precio', value: deCentavos(a?.precio), inputMode: 'decimal', placeholder: '0.00' }, 'En la factura lo puedes cambiar.'),
      area('Detalle (opcional)', { name: 'detalle', value: a?.detalle || '', maxLength: 1000 }), h('label', { class: 'campo' }, 'Negocio', h('select', { name: 'negocio' }, h('option', { value: '' }, 'Todos los negocios'), activos().map((n) => h('option', { value: n.id, selected: n.id === a?.negocio }, n.nombre)))),
      a && h('div', {}, h('button', { type: 'button', class: 'texto mal', onclick: (e) => intentar(async () => { await api('DELETE', `articulo/${a.id}`); G.articulos = G.articulos.filter((x) => x !== a); e.target.closest('dialog').close(); pintar(); avisar('Artículo borrado'); }, e.target) }, 'Borrar artículo'))],
    alEnviar: async (c) => { const r = await api(a ? 'PUT' : 'POST', a ? `articulo/${a.id}` : 'articulo', { nombre: c.nombre.value, precio: aCentavos(c.precio.value), detalle: c.detalle.value, negocio: +c.negocio.value || null }); if (a) Object.assign(a, r); else G.articulos.push(r); G.articulos.sort((x, y) => x.nombre.localeCompare(y.nombre, 'es')); pintar(); } });
  const pintar = () => {
    const l = G.articulos.filter((a) => norm(a.nombre).includes(norm(q)));
    reg.replaceChildren(...(l.length ? l.map((a) => h('button', { class: 'f art', onclick: () => editar(a) }, h('span', {}, h('b', {}, a.nombre), a.detalle && h('span', { class: 'sub' }, a.detalle)), h('span', { class: 'fe suave' }, a.negocio ? negocioDe(a.negocio)?.nombre : 'Todos'), h('span', { class: 't cifra' }, dinero(a.precio))))
      : [h('div', { class: 'vacio' }, h('h2', {}, q ? 'Ningún artículo coincide' : 'Todavía no hay artículos'), !q && h('p', { class: 'suave' }, 'Guarda aquí lo que más vendes para ponerlo en la factura con su precio. Lo que no esté aquí se escribe directo en la factura.'))]));
  };
  marco('articulos', h('main', { class: 'pag' }, h('div', { class: 'linea entre' }, h('h1', {}, 'Artículos'), h('button', { class: 'b p', onclick: () => editar() }, 'Agregar artículo')), h('input', { type: 'search', placeholder: 'Buscar artículo', 'aria-label': 'Buscar artículo', oninput: (e) => { q = e.target.value; pintar(); } }), reg)); pintar();
}

// --- Negocios y diseño ---
function verNegocios() {
  const q = G.negocios.filter((n) => n.quitado);
  marco('negocios', h('main', { class: 'pag' }, h('div', { class: 'linea entre' }, h('h1', {}, 'Negocios'), h('a', { class: 'b p', href: '#/negocio/nuevo' }, 'Agregar negocio')),
    h('div', { class: 'reg' }, activos().map((n) => { const faltan = [!n.logo && 'logo', !n.telefono && 'teléfono', !n.direccion && 'dirección'].filter(Boolean);
      return h('div', { class: 'neg' }, n.logo ? h('img', { src: logoDe(n), alt: '' }) : h('span', { class: 'suave' }, 'Sin logo'), h('div', {}, h('h3', {}, n.nombre), h('p', { class: 'suave' }, n.lema), h('p', { class: 'suave' }, n.diseno ? 'Diseño propio' : 'Diseño general', faltan.length ? `. Falta: ${faltan.join(', ')}` : '')), h('a', { class: 'b', href: `#/negocio/${n.id}` }, 'Datos y diseño')); }),
    !activos().length && h('div', { class: 'vacio' }, h('h2', {}, 'No hay negocios'))),
    h('div', { class: 'hoja-c linea entre' }, h('div', {}, h('h2', {}, 'Diseño general'), h('p', { class: 'suave' }, 'Lo usan los negocios que no tienen un diseño propio.')), h('a', { class: 'b', href: '#/diseno' }, 'Cambiar diseño')),
    q.length > 0 && h('div', { class: 'hoja-c pila' }, h('h2', {}, 'Quitados'), q.map((n) => h('div', { class: 'linea entre' }, n.nombre, h('button', { class: 'b chico', onclick: (e) => intentar(async () => { await api('POST', `negocio/${n.id}/recuperar`); G = await api('GET', 'datos'); verNegocios(); }, e.currentTarget) }, 'Recuperar'))))));
}
// Achica el logo, le quita el borde vacío y lo deja listo para la pantalla y el PDF.
async function prepararLogo(archivo) {
  const u = URL.createObjectURL(archivo); const im = new Image(); im.src = u;
  try { await im.decode(); } catch { throw new Error('No pude abrir esa imagen. Usa un archivo PNG o JPG.'); } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); }
  const W = im.naturalWidth || 800; const H = im.naturalHeight || 800; const e = Math.min(1600 / Math.max(W, H), archivo.type.includes('svg') ? 99 : 1);
  const c = h('canvas', { width: Math.max(1, Math.round(W * e)), height: Math.max(1, Math.round(H * e)) }); const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height);
  const p = x.getImageData(0, 0, c.width, c.height).data; let a = c.width; let b = c.height; let d = -1; let f = -1;
  for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) { const k = (j * c.width + i) * 4; if (p[k + 3] > 12 && (p[k] < 246 || p[k + 1] < 246 || p[k + 2] < 246)) { if (i < a) a = i; if (i > d) d = i; if (j < b) b = j; if (j > f) f = j; } }
  if (d < 0) { a = 0; b = 0; d = c.width - 1; f = c.height - 1; }
  const w = d - a + 1; const al = f - b + 1; const z = Math.min(1, 1000 / Math.max(w, al)); const s = h('canvas', { width: Math.max(1, Math.round(w * z)), height: Math.max(1, Math.round(al * z)) }); const y = s.getContext('2d'); y.imageSmoothingQuality = 'high'; y.drawImage(c, a, b, w, al, 0, 0, s.width, s.height);
  const blob = await new Promise((r) => s.toBlob(r, 'image/png')); if (!blob) throw new Error('No pude preparar esa imagen.');
  return { blob, ancho: s.width, alto: s.height };
}
const MUESTRA = { numero: 125, fecha: hoy(), vence: '', cliente: { nombre: 'María Rodríguez', telefono: '809-555-0142', direccion: 'Calle Principal 12' }, lineas: [{ nombre: 'Artículo de ejemplo', detalle: 'Con su detalle', cant: 2, precio: 75000 }, { nombre: 'Servicio de ejemplo', detalle: '', cant: 1, precio: 350000 }, { nombre: 'Otro artículo', detalle: '', cant: 10, precio: 12550 }], descuento: { tipo: 'monto', valor: 25000 }, itbis: 0, abono: 200000, nota: 'Así se ve una nota.' };
const TONOS = ['#1f3f9e', '#0b6e83', '#1d7a4a', '#b5281e', '#d9622b', '#c2317f', '#6a2fb0', '#f2b705', '#16223d'];
const VER = { nombre: 'Nombre', lema: 'Lema', rnc: 'RNC', telefono: 'Teléfono', correo: 'Correo', direccion: 'Dirección', redes: 'Redes', pago: 'Forma de pago', firma: 'Líneas para firmar', marca: 'Logo de fondo' };
function editarNegocio(orig) {
  if (orig === undefined) { ir('#/negocios'); return; }
  const gen = orig === 'general'; const copia = (x) => JSON.parse(JSON.stringify(x));
  const n = gen ? { ...(activos()[0] || { nombre: 'Tu negocio' }), diseno: copia(G.diseno) } : orig ? copia(orig) : { nombre: '', diseno: null };
  let logoNuevo = null; const V = previa(); const cajaD = h('div', { class: 'pila' });
  const pintar = () => V.pintar({ ...MUESTRA, numero: G.siguiente }, { ...n, nombre: n.nombre || 'Nombre del negocio' }); const cambio = () => { sucio = true; pintar(); };
  const controles = () => {
    const d = n.diseno; const fs = (t, ...x) => h('fieldset', {}, h('legend', {}, t), x); const seg = (k, ops) => segmento(ops, d[k], (v) => { d[k] = v; cambio(); });
    const tono = h('input', { type: 'color', value: d.color, 'aria-label': 'Otro color', oninput: (e) => { d.color = e.target.value; tonos.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false')); cambio(); } });
    const tonos = h('div', { class: 'tonos' }, TONOS.map((c) => h('button', { type: 'button', style: `background:${c}`, 'aria-label': `Color ${c}`, 'aria-pressed': String(c === d.color), onclick: (e) => { d.color = c; tono.value = c; tonos.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); cambio(); } })), tono);
    return [fs('Modelo', seg('modelo', [['clasica', 'Clásica'], ['franja', 'Con franja'], ['sencilla', 'Sencilla']])), fs('Color', tonos),
      fs('Letra', seg('letra', [['moderna', h('span', { style: 'font-family:Hoja-moderna' }, 'Moderna')], ['clasica', h('span', { style: 'font-family:Hoja-clasica' }, 'Clásica')], ['condensada', h('span', { style: 'font-family:Hoja-condensada' }, 'Condensada')], ['redonda', h('span', { style: 'font-family:Hoja-redonda' }, 'Redonda')]])),
      fs('Posición del logo', seg('logo', [['izquierda', 'Izquierda'], ['centro', 'Centro'], ['derecha', 'Derecha']])), h('label', { class: 'campo' }, 'Tamaño del logo', h('input', { type: 'range', min: 30, max: 160, value: d.logoAlto, oninput: (e) => { d.logoAlto = +e.target.value; cambio(); } })),
      fs('Tabla de artículos', seg('tabla', [['cuadros', 'Con cuadros'], ['lineas', 'Solo líneas'], ['alterna', 'Filas de color']])),
      fs('Qué sale en la factura', h('div', { class: 'dos', style: 'gap:0 12px' }, Object.entries(VER).map(([k, t]) => casilla(t, d.ver[k], (v) => { d.ver[k] = v; cambio(); })))),
      campo('Título', { value: d.titulo, maxLength: 30, oninput: (e) => { d.titulo = e.target.value; cambio(); } }, 'Por ejemplo: Factura, Recibo o Cotización.'), campo('Mensaje al final', { value: d.mensaje, maxLength: 120, oninput: (e) => { d.mensaje = e.target.value; cambio(); } }),
      area('Condiciones', { value: d.condiciones, maxLength: 900, placeholder: 'Por ejemplo: 50% para empezar el trabajo.', oninput: (e) => { d.condiciones = e.target.value; cambio(); } })];
  };
  const ponD = () => cajaD.replaceChildren(...(n.diseno ? controles() : [h('p', { class: 'suave' }, 'Este negocio usa el diseño general.')])); ponD();
  const cd = (k, t, at, nota) => campo(t, { value: n[k] || '', maxLength: 100, ...at, oninput: (e) => { n[k] = e.target.value; cambio(); } }, nota);
  const marcoL = h('div', { class: 'marco-l' }); const bQ = h('button', { type: 'button', class: 'texto mal', onclick: () => { n.logo = null; n.logoLocal = null; logoNuevo = 'quitar'; ponL(); cambio(); } }, 'Quitar logo');
  const ponL = () => { marcoL.replaceChildren(n.logo ? h('img', { src: logoDe(n), alt: 'Logo' }) : 'Sin logo'); bQ.hidden = !n.logo; }; ponL();
  const arch = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: (e) => intentar(async () => { const a = e.target.files[0]; if (!a) return; logoNuevo = await prepararLogo(a); n.logo = { ancho: logoNuevo.ancho, alto: logoNuevo.alto, v: 0 }; n.logoLocal = URL.createObjectURL(logoNuevo.blob); ponL(); cambio(); arch.value = ''; }) });
  const guardar = (e) => intentar(async () => {
    if (gen) { G.diseno = await api('PUT', 'diseno', n.diseno); } else {
      const r = await api(n.id ? 'PUT' : 'POST', n.id ? `negocio/${n.id}` : 'negocio', n); n.id = r.id; // si falla el logo, el próximo intento no crea otro negocio
      if (logoNuevo === 'quitar') { if (r.logo) await api('DELETE', `negocio/${r.id}/logo`); } else if (logoNuevo) await api('PUT', `negocio/${r.id}/logo?ancho=${logoNuevo.ancho}&alto=${logoNuevo.alto}`, logoNuevo.blob);
      G = await api('GET', 'datos');
    }
    avisar('Guardado'); ir('#/negocios');
  }, e.currentTarget);
  const taller = h('main', { class: 'taller' }, h('div', { class: 'lado' }, h('div', { class: 'linea entre' }, h('h1', {}, gen ? 'Diseño general' : orig ? orig.nombre : 'Agregar negocio'), h('a', { class: 'b chico', href: '#/negocios' }, 'Salir')),
    !gen && h('section', { class: 'hoja-c pila' }, h('h2', {}, 'Datos'), h('div', { class: 'logo-c' }, marcoL, h('div', {}, h('button', { type: 'button', class: 'b', onclick: () => arch.click() }, 'Subir logo'), ' ', bQ, arch)),
      cd('nombre', 'Nombre', { maxLength: 80 }), cd('lema', 'Lema o a qué se dedica', { maxLength: 120 }), h('div', { class: 'dos' }, cd('telefono', 'Teléfonos', { maxLength: 80 }), cd('rnc', 'RNC o cédula', { maxLength: 30 })), cd('direccion', 'Dirección', { maxLength: 200 }), h('div', { class: 'dos' }, cd('correo', 'Correo', { inputMode: 'email' }), cd('redes', 'Redes', { maxLength: 120, placeholder: '@negocio' })),
      area('Forma de pago', { value: n.pago || '', maxLength: 600, placeholder: 'Banco, tipo y número de cuenta, a nombre de quién', oninput: (e) => { n.pago = e.target.value; cambio(); } }, 'Sale en la factura para que el cliente sepa dónde pagar.')),
    h('section', { class: 'hoja-c pila' }, !gen && h('h2', {}, 'Diseño'), !gen && casilla('Usar el diseño general', !n.diseno, (v) => { n.diseno = v ? null : copia(orig?.diseno || G.diseno); ponD(); cambio(); }), cajaD),
    orig && !gen && h('div', {}, h('button', { class: 'texto mal', onclick: () => formulario({ titulo: `Quitar ${orig.nombre}`, texto: 'Deja de salir al crear facturas. Si ya tiene facturas, se conservan y lo puedes recuperar.', boton: 'Quitar negocio', mal: true, alEnviar: async () => { await api('DELETE', `negocio/${orig.id}`); G = await api('GET', 'datos'); ir('#/negocios'); } }) }, 'Quitar negocio'))),
  h('div', { class: 'vista' }, V.caja), h('div', { class: 'cierre' }, h('span', { class: 'crece' }), h('button', { class: 'b solo-movil', onclick: (e) => { const v = taller.classList.toggle('ver'); e.currentTarget.textContent = v ? 'Editar' : 'Ver'; scrollTo(0, 0); } }, 'Ver'), h('button', { class: 'b p', onclick: guardar }, 'Guardar')));
  marco('negocios', taller, true); pintar();
}

// --- Ajustes ---
function verAjustes() {
  const forma = (titulo, texto, campos, boton, fn) => { const err = h('p', { class: 'error', role: 'alert' }); return h('form', { class: 'hoja-c pila', onsubmit: async (e) => { e.preventDefault(); err.textContent = ''; const b = $('.b', e.target); b.disabled = true; try { await fn(e.target.elements, e.target); } catch (x) { err.textContent = x.message; } b.disabled = false; } }, h('h2', {}, titulo), texto && h('p', { class: 'suave' }, texto), campos, err, h('div', {}, h('button', { class: 'b p' }, boton))); };
  marco('ajustes', h('main', { class: 'pag estrecha' }, h('h1', {}, 'Ajustes'),
    forma('Número de factura', 'Es uno solo para todos los negocios y sube con cada factura.', campo('La próxima factura será la', { name: 'sig', inputMode: 'numeric', required: true, value: G.siguiente }), 'Guardar número', async (c) => { G.siguiente = (await api('PUT', 'siguiente', { siguiente: c.sig.value })).siguiente; avisar('Número guardado'); }),
    forma('Cambiar la clave', 'Se cierra en todos los equipos y hay que entrar con la nueva.', [h('input', { type: 'text', value: 'aura-facturas', autocomplete: 'username', hidden: true }), campo('Clave actual', { name: 'actual', type: 'password', required: true, autocomplete: 'current-password' }), campo('Clave nueva', { name: 'nueva', type: 'password', required: true, autocomplete: 'new-password' }, 'Al menos 8 caracteres.')], 'Cambiar clave', async (c, f) => { await api('POST', 'clave', { actual: c.actual.value, nueva: c.nueva.value }); f.reset(); avisar('Clave cambiada'); }),
    h('div', {}, h('button', { class: 'b', onclick: (e) => intentar(async () => { await api('POST', 'salir'); G = null; puerta(); }, e.currentTarget) }, 'Cerrar sesión en este equipo'))));
}
puerta();
