'use strict';
// Cuentas y dibujo de la factura. Se arma una sola vez (en puntos, carta 612x792) y de ahí salen
// la pantalla, la impresión (SVG) y el PDF, para que los tres sean iguales.
(function (g) {
  const W = 612; const H = 792; const M = 40; const A = W - M * 2;
  const TINTA = '#1c2333'; const GRIS = '#5d6577'; const RAYA = '#c9ced9';

  // --- Cuentas (todo en centavos) ---
  function calcular(f) {
    const lineas = (f.lineas || []).map((l) => Math.round((Number(l.cant) || 0) * (Number(l.precio) || 0)));
    const subtotal = lineas.reduce((a, b) => a + b, 0);
    const v = Number(f.descuento?.valor) || 0;
    const descuento = Math.max(0, Math.min(Math.max(0, subtotal), f.descuento?.tipo === 'pct' ? Math.round(subtotal * v / 100) : Math.round(v)));
    const itbis = Math.round((subtotal - descuento) * (Number(f.itbis) || 0) / 100);
    const total = subtotal - descuento + itbis;
    const abono = Number(f.abono) || 0;
    return { lineas, subtotal, descuento, itbis, total, abono, balance: total - abono };
  }
  const estado = (f) => (f.anulada ? 'anulada' : f.abono >= f.total && f.total > 0 ? 'pagada' : f.abono > 0 ? 'abonada' : 'pendiente');
  const dinero = (c) => `${c < 0 ? '-' : ''}RD$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const numero = (n) => String(n ?? '').padStart(4, '0');
  const fecha = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
  // (829) 340-8040. Puede haber varios en el mismo texto; lo que no tenga 10 dígitos se deja como está.
  const telefono = (s) => String(s ?? '').replace(/(?<!\d)(?:\+?1[\s.-]*)?\(?(\d{3})\)?[\s.-]*(\d{3})[\s.-]*(\d{4})(?!\d)/g, '($1) $2-$3');
  // --- Meses de los servicios mensuales. Un periodo es 'AAAA-MM' ---
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const masMeses = (p, n) => { const [a, m] = p.split('-').map(Number); const t = a * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; };
  // Si el mes no tiene ese día (31 en abril, 30 en febrero), se cobra el último.
  const diaDeCobro = (p, dia) => { const [a, m] = p.split('-').map(Number); return `${p}-${String(Math.min(dia, new Date(Date.UTC(a, m, 0)).getUTCDate())).padStart(2, '0')}`; };
  const nombreMes = (p) => `${MESES[+p.slice(5) - 1]} ${p.slice(0, 4)}`;
  const sinMes = (n) => String(n ?? '').replace(new RegExp(`[\\s,]*(\\b(del? mes de|del mes|de|mes de)\\s+)?\\b(${MESES.join('|')})\\b(\\s+(de\\s+)?\\d{4})?\\s*$`, 'i'), '').trim() || 'Pago';
  const lineaMes = (n, p) => `${sinMes(n)} de ${nombreMes(p)}`;
  // Las letras de la factura no traen emojis ni signos raros: se quitan para que no salgan cuadritos en el PDF.
  const limpiar = (s) => String(s ?? '').normalize('NFC').replace(/\t/g, ' ').replace(/[\u00a0\u202f]/g, ' ')
    .replace(/[^\n\x20-\x7e\u00a1-\u00ff\u0152\u0153\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac]/g, '');

  const DISENO = {
    modelo: 'clasica', color: '#1f3f9e', letra: 'moderna', logo: 'izquierda', logoAlto: 80, tabla: 'cuadros', titulo: 'Factura',
    mensaje: 'Gracias por su preferencia', condiciones: '',
    ver: { nombre: true, lema: true, rnc: true, telefono: true, correo: true, direccion: true, redes: true, pago: true, firma: false, marca: false, sello: true },
  };
  const completar = (d) => ({ ...DISENO, ...(d || {}), ver: { ...DISENO.ver, ...(d?.ver || {}) } });

  const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mezclar = (c, p) => `#${rgb(c).map((x) => Math.round(x * p + 255 * (1 - p)).toString(16).padStart(2, '0')).join('')}`;
  const luz = (c) => { const [r, v, a] = rgb(c).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * v + 0.0722 * a; };
  const encima = (c) => (luz(c) > 0.4 ? TINTA : '#ffffff');
  // Un color muy claro no se lee como letra sobre papel blanco: se oscurece.
  const legible = (c) => { let x = rgb(c); let s = c; for (let i = 0; i < 12 && luz(s) > 0.25; i++) { x = x.map((n) => Math.round(n * 0.85)); s = `#${x.map((n) => n.toString(16).padStart(2, '0')).join('')}`; } return s; };

  const hoyTexto = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // El sello dice cómo está el documento. La anulada ya lleva su letrero grande.
  function selloDe(f, t, color) {
    if (f.anulada) return null; const vencido = f.vence && f.vence < (f.hoy || hoyTexto());
    if (f.tipo === 'cotizacion') return vencido ? ['COTIZACIÓN VENCIDA', `Venció el ${fecha(f.vence)}`, '#b3261e'] : ['COTIZACIÓN', f.vence ? `Válida hasta el ${fecha(f.vence)}` : '', color];
    if (!(t.total > 0)) return null;
    if (t.abono >= t.total) return ['PAGADO', fecha(f.pagada), '#1d7a4a'];
    if (vencido) return ['VENCIDA', `Venció el ${fecha(f.vence)}`, '#b3261e'];
    if (t.abono > 0) return ['ABONADA', `Falta ${dinero(t.balance)}`, '#1f3f9e'];
    return ['PENDIENTE', f.vence ? `Vence el ${fecha(f.vence)}` : 'Por pagar', '#a85a00'];
  }

  // medir(texto, tamaño, negrita) -> ancho en puntos
  function armar(f, n, dis, medir) {
    const D = completar(dis); const V = D.ver;
    const C = /^#[0-9a-f]{6}$/i.test(D.color) ? D.color : DISENO.color;
    const CL = legible(C); const SUAVE = mezclar(C, 0.1);
    const t = calcular(f);
    const paginas = []; let P; let y = 0;
    const PIE = H - M - 22;

    const partir = (txt, ancho, s, b) => {
      const out = [];
      for (const par of limpiar(txt).split('\n')) {
        let l = '';
        for (let pal of par.split(/ +/)) {
          while (medir(pal, s, b) > ancho && pal.length > 1) { // palabra más larga que la columna
            if (l) { out.push(l); l = ''; }
            let k = pal.length - 1; while (k > 1 && medir(pal.slice(0, k), s, b) > ancho) k--;
            out.push(pal.slice(0, k)); pal = pal.slice(k);
          }
          const x = l ? `${l} ${pal}` : pal;
          if (l && medir(x, s, b) > ancho) { out.push(l); l = pal; } else l = x;
        }
        out.push(l);
      }
      while (out.length && !out[out.length - 1]) out.pop();
      return out;
    };
    const txt = (x, yy, s, texto, o = {}) => { const v = limpiar(texto); if (v) P.push({ t: 'txt', x, y: yy, s, v, b: !!o.b, c: o.c || TINTA, a: o.a || 'i' }); };
    const rect = (x, yy, w, h, o) => P.push({ t: 'rect', x, y: yy, w, h, ...o });
    const lin = (x1, y1, x2, y2, c = RAYA, g2 = 0.75) => P.push({ t: 'lin', x1, y1, x2, y2, c, g: g2 });
    // Varias líneas; devuelve la y siguiente.
    const bloque = (x, yy, ancho, s, texto, o = {}) => {
      for (const l of partir(texto, ancho, s, o.b)) { yy += s * 1.3; txt(o.a === 'f' ? x + ancho : o.a === 'm' ? x + ancho / 2 : x, yy - s * 0.3, s, l, o); }
      return yy;
    };

    const logo = n.logo && n.logo.ancho > 0 ? n.logo : null;
    const LE = logo ? Math.min(D.logoAlto / logo.alto, 260 / logo.ancho) : 0;
    const lw = logo ? logo.ancho * LE : 0; const lh = logo ? logo.alto * LE : 0;
    const cot = f.tipo === 'cotizacion'; const titulo = cot ? 'Cotización' : D.titulo || 'Factura'; const VENCE = cot ? 'Válida hasta' : 'Vence'; const num = `No. ${numero(f.numero)}`;

    function hoja() {
      P = []; paginas.push(P);
      if (V.marca && logo) { const e = Math.min(380 / logo.ancho, 380 / logo.alto); P.push({ t: 'img', x: (W - logo.ancho * e) / 2, y: (H - logo.alto * e) / 2, w: logo.ancho * e, h: logo.alto * e, op: 0.07 }); }
      y = M;
      if (paginas.length > 1) {
        txt(M, y + 10, 10, n.nombre, { b: true });
        txt(W - M, y + 10, 10, `${titulo} ${num}`, { b: true, a: 'f', c: CL });
        y += 18; lin(M, y, W - M, y, CL, 1); y += 12;
      }
    }
    const salto = (alto) => { if (y + alto <= PIE) return false; hoja(); return true; };

    // --- Sello ---
    const S = V.sello ? selloDe(f, t, CL) : null; const ROT = 7;
    const sw = S ? Math.max(medir(S[0], 17, true), medir(S[1], 8.5, true)) + 24 : 0; const sh = S && !S[1] ? 32 : 42;
    const sAlto = sh + sw * Math.sin(ROT * Math.PI / 180); // lo que ocupa ya inclinado
    let puesto = !S;
    const sellar = (cx, cy, op = 0.9) => { puesto = true; P.push({ t: 'sello', cx, cy, w: sw, h: sh, rot: ROT, c: S[2], l1: S[0], l2: S[1], op }); };

    // --- Encabezado ---
    hoja();
    const datos = [
      V.nombre && [n.nombre, 15, { b: true }],
      V.lema && n.lema && [n.lema, 9.5, { c: GRIS }],
      V.rnc && n.rnc && [`RNC/Cédula: ${n.rnc}`, 9, { c: GRIS }],
      V.direccion && n.direccion && [n.direccion, 9, { c: GRIS }],
      V.telefono && n.telefono && [`Tel.: ${telefono(n.telefono)}`, 9, { c: GRIS }],
      V.correo && n.correo && [n.correo, 9, { c: GRIS }],
      V.redes && n.redes && [n.redes, 9, { c: GRIS }],
    ].filter(Boolean);
    const escribir = (x, yy, w, a) => { for (const [v, s, o] of datos) yy = bloque(x, yy, w, s, v, { ...o, a }) + 1; return yy; };
    const ponerLogo = (x, yy) => P.push({ t: 'img', x, y: yy, w: lw, h: lh });
    const franja = D.modelo === 'franja'; const CAJA = 168;
    const cajaTitulo = (x, yy, a) => { // título, número y fechas; devuelve la y de abajo
      const fin = a === 'f' ? x + CAJA : x;
      const s = Math.min(D.modelo === 'sencilla' ? 28 : 22, 22 * CAJA / Math.max(1, medir(limpiar(titulo), 22, true)));
      txt(fin, yy + 22, s, titulo, { b: true, c: CL, a });
      const filas = [['No.', numero(f.numero), true], ['Fecha', fecha(f.fecha)], f.vence && [VENCE, fecha(f.vence)]].filter(Boolean);
      let z = yy + 34;
      if (D.modelo === 'clasica') {
        rect(x, z, CAJA, filas.length * 19, { borde: CL, g: 0.9 });
        filas.forEach(([k, v, b], i) => { if (i) lin(x, z + i * 19, x + CAJA, z + i * 19, mezclar(CL, 0.4)); txt(x + 8, z + i * 19 + 13, 9.5, k, { c: GRIS }); txt(x + CAJA - 8, z + i * 19 + 13.5, b ? 12 : 10, v, { b, a: 'f' }); });
        return z + filas.length * 19;
      }
      for (const [k, v, b] of filas) { z += b ? 16 : 13; txt(fin, z, b ? 13 : 9.5, `${k} ${v}`, { b, a, c: b ? TINTA : GRIS }); }
      return z + 4;
    };
    if (D.logo === 'centro') {
      if (logo) { ponerLogo((W - lw) / 2, y); y += lh + 4; }
      y = escribir(M, y, A, 'm') + 10;
      if (!franja) {
        if (D.modelo === 'sencilla') lin(M, y, W - M, y, CL, 1.2);
        y += 8;
        const anchoTit = A - 200;
        txt(M, y + 20, Math.min(22, 22 * anchoTit / Math.max(1, medir(limpiar(titulo), 22, true))), titulo, { b: true, c: CL });
        txt(W - M, y + 11, 13, num, { b: true, a: 'f' });
        txt(W - M, y + 25, 9.5, `Fecha ${fecha(f.fecha)}${f.vence ? `   ${VENCE} ${fecha(f.vence)}` : ''}`, { a: 'f', c: GRIS });
        y += 32;
      }
    } else {
      const der = D.logo === 'derecha';
      const w = franja ? A : A - CAJA - 20; // espacio para los datos del negocio
      const x0 = der && !franja ? W - M - w : M;
      let y1;
      if (franja && der) { if (logo) ponerLogo(W - M - lw, y); y1 = Math.max(y + lh, escribir(M, y, A - lw - 16, 'i')); }
      else if (der) { if (logo) ponerLogo(W - M - lw, y); y1 = escribir(x0, y + (logo ? lh + 4 : 0), w, 'f'); }
      else if (logo && lw > 150 && !franja) { ponerLogo(M, y); y1 = escribir(M, y + lh + 4, w, 'i'); }
      else { if (logo) ponerLogo(M, y); const d = logo ? lw + 14 : 0; y1 = Math.max(y + lh, escribir(M + d, y, w - d, 'i')); }
      const y2 = franja ? y : cajaTitulo(der ? M : W - M - CAJA, y, der ? 'i' : 'f');
      y = Math.max(y1, y2) + (franja ? 10 : 6);
    }
    if (franja) {
      const e = encima(C);
      rect(M, y, A, 32, { fill: C });
      txt(M + 12, y + 22, Math.min(17, 17 * 200 / Math.max(1, medir(limpiar(titulo), 17, true))), titulo, { b: true, c: e });
      txt(M + A / 2, y + 21, 14, num, { b: true, c: e, a: 'm' });
      txt(W - M - 12, y + (f.vence ? 14 : 20.5), f.vence ? 9 : 10, `Fecha ${fecha(f.fecha)}`, { c: e, a: 'f' });
      if (f.vence) txt(W - M - 12, y + 26, 9, `${VENCE} ${fecha(f.vence)}`, { c: e, a: 'f' });
      y += 32;
    }
    y += 8;

    // --- Cliente ---
    const c = f.cliente || {};
    const det = [c.rnc && `RNC/Cédula: ${c.rnc}`, c.telefono && `Tel.: ${telefono(c.telefono)}`, c.correo].filter(Boolean).join(', ');
    if (c.nombre || det || c.direccion) {
      const y0 = y; const q = D.modelo === 'sencilla' ? 0 : 10; const i0 = P.length;
      y += q ? 6 : 0;
      y = bloque(M + q, y, A - q * 2, 8.5, 'Cliente', { c: GRIS });
      if (c.nombre) y = bloque(M + q, y, A - q * 2, 11.5, c.nombre, { b: true });
      if (det) y = bloque(M + q, y, A - q * 2, 9.5, det);
      if (c.direccion) y = bloque(M + q, y, A - q * 2, 9.5, c.direccion);
      y += 7;
      // El sello va a la derecha del cliente si los textos le dejan sitio.
      const libre = P.slice(i0).filter((e) => e.t === 'txt').reduce((m, e) => Math.min(m, W - M - 10 - e.x - medir(e.v, e.s, e.b)), A);
      if (S && libre > sw + 22) { y = Math.max(y, y0 + sAlto + 6); sellar(W - M - 14 - sw / 2, (y0 + y) / 2); }
      if (D.modelo === 'clasica') rect(M, y0, A, y - y0, { borde: RAYA, g: 0.75 });
      if (franja) P.splice(i0, 0, { t: 'rect', x: M, y: y0, w: A, h: y - y0, fill: SUAVE });
      y += 10;
    }

    // --- Artículos ---
    const anchoDe = (arr, s) => Math.max(...arr.map((v) => medir(v, s, false)));
    const cants = (f.lineas || []).map((l) => Number(l.cant || 0).toLocaleString('en-US', { maximumFractionDigits: 3 }));
    const cPrecio = Math.max(82, anchoDe(['', ...(f.lineas || []).map((l) => dinero(l.precio || 0))], 10) + 16);
    const cImp = Math.max(88, anchoDe(['', ...t.lineas.map(dinero)], 10) + 16);
    const cCant = Math.max(46, anchoDe(['', ...cants], 10) + 14);
    const X = [M, M + cCant, W - M - cImp - cPrecio, W - M - cImp, W - M];
    let yTabla;
    const lleno = D.modelo !== 'sencilla';
    const cabeza = () => {
      yTabla = y;
      if (lleno) rect(M, y, A, 20, { fill: C });
      const o = { b: true, c: lleno ? encima(C) : CL };
      txt((X[0] + X[1]) / 2, y + 13.5, 9.5, 'Cant.', { ...o, a: 'm' });
      txt(X[1] + 8, y + 13.5, 9.5, 'Descripción', o);
      txt(X[3] - 8, y + 13.5, 9.5, 'Precio', { ...o, a: 'f' });
      txt(X[4] - 8, y + 13.5, 9.5, 'Importe', { ...o, a: 'f' });
      y += 20; if (!lleno) lin(M, y, W - M, y, CL, 1.2);
    };
    const cerrarTabla = () => {
      if (D.tabla === 'cuadros') { rect(M, yTabla, A, y - yTabla, { borde: mezclar(CL, 0.6), g: 0.75 }); for (const x of [X[1], X[2], X[3]]) lin(x, yTabla + (lleno ? 20 : 0), x, y, mezclar(CL, 0.6)); }
      else lin(M, y, W - M, y, CL, 1);
    };
    salto(60); cabeza();
    (f.lineas || []).forEach((l, i) => {
      const w = X[2] - X[1] - 16;
      let ren = [...partir(l.nombre, w, 10, false).map((v) => [v, 10, TINTA]), ...partir(l.detalle, w, 8.5, false).map((v) => [v, 8.5, GRIS])];
      if (!ren.length) ren = [['', 10, TINTA]];
      let primero = true;
      while (ren.length) { // una descripción larguísima puede seguir en la otra hoja
        let alto = 9; let k = 0;
        while (k < ren.length && y + alto + ren[k][1] * 1.3 <= PIE) alto += ren[k++][1] * 1.3;
        if (k < ren.length && (k === 0 || (primero && ren.length <= 12))) { cerrarTabla(); hoja(); cabeza(); continue; }
        if (D.tabla === 'alterna' && i % 2) rect(M, y, A, alto, { fill: SUAVE });
        if (primero) {
          txt((X[0] + X[1]) / 2, y + 14, 10, cants[i], { a: 'm' });
          txt(X[3] - 8, y + 14, 10, dinero(l.precio || 0), { a: 'f' });
          txt(X[4] - 8, y + 14, 10, dinero(t.lineas[i]), { a: 'f' });
        }
        let z = y + 4;
        for (const [v, s, col] of ren.slice(0, k)) { z += s * 1.3; txt(X[1] + 8, z - s * 0.3, s, v, { c: col }); }
        y += alto; ren = ren.slice(k); primero = false;
        if (!ren.length && i < f.lineas.length - 1 && D.tabla !== 'alterna') lin(M, y, W - M, y);
      }
    });
    cerrarTabla(); y += 10;

    // --- Totales a la derecha, notas a la izquierda ---
    const filas = [];
    if (t.descuento || t.itbis) filas.push(['Subtotal', t.subtotal]);
    if (t.descuento) filas.push([f.descuento.tipo === 'pct' ? `Descuento ${Number(f.descuento.valor)}%` : 'Descuento', -t.descuento]);
    if (t.itbis) filas.push([`ITBIS ${Number(f.itbis)}%`, t.itbis]);
    filas.push(['Total', t.total, true]);
    if (t.abono) { filas.push([t.abono >= t.total ? 'Pagado' : 'Abono', t.abono]); filas.push(['Balance', t.balance, t.balance > 0 ? 'b' : '']); }
    const altoTot = filas.reduce((a, r) => a + (r[2] === true ? 28 : 17), 0);
    const wT = Math.max(210, medir(dinero(t.total), 14, true) + 90);
    salto(altoTot + 6);
    const pagTot = paginas.length; const yTot = y; let z = y;
    for (const [k, v, b] of filas) {
      if (b === true) {
        z += 2;
        if (lleno) rect(W - M - wT, z, wT, 24, { fill: C }); else { lin(W - M - wT, z, W - M, z, CL, 1.2); }
        const col = lleno ? encima(C) : CL;
        txt(W - M - wT + 10, z + 16.5, 12, k, { b: true, c: col }); txt(W - M - 8, z + 17, 14, dinero(v), { b: true, c: col, a: 'f' }); z += 26;
      } else { txt(W - M - wT + 10, z + 12, 10, k, { c: GRIS, b: b === 'b' }); txt(W - M - 8, z + 12, 10, dinero(v), { a: 'f', b: b === 'b' }); z += 17; }
    }
    const wN = A - wT - 18;
    for (const [tit, v] of [['Nota', f.nota], ['Forma de pago', V.pago && n.pago], ['Condiciones', D.condiciones]]) {
      const r = v ? partir(v, wN, 9, false) : [];
      if (!r.length) continue;
      salto(26); txt(M, y + 10, 9, tit, { b: true, c: CL }); y += 13;
      for (const l of r) { salto(12); txt(M, y + 9, 9, l); y += 12; }
      y += 7;
    }
    if (paginas.length === pagTot) y = Math.max(y, z); 
    void yTot;
    const firmaAlto = V.firma ? 46 : 0;
    if (!puesto) { if (y + sAlto + 16 + firmaAlto <= PIE) { y += 12 + sAlto / 2; sellar(W - M - 14 - sw / 2, y); y += sAlto / 2 + 4; } else sellar(M + 90 + sw / 2, Math.min(y, PIE) - sAlto / 2, 0.3); }

    if (V.firma) {
      salto(60); y = Math.max(y + 40, PIE - 16);
      for (const [x, v] of [[M + 20, 'Entregado por'], [W - M - 220, 'Recibido por']]) { lin(x, y, x + 200, y, TINTA, 0.75); txt(x + 100, y + 12, 9, v, { a: 'm', c: GRIS }); }
    }
    paginas.forEach((pg, i) => {
      P = pg;
      if (D.mensaje && i === paginas.length - 1) txt(W / 2, H - M, Math.min(10, 10 * (A - 110) / Math.max(1, medir(limpiar(D.mensaje), 10, true))), D.mensaje, { a: 'm', b: true, c: CL });
      if (paginas.length > 1) txt(W - M, H - M, 8.5, `Página ${i + 1} de ${paginas.length}`, { a: 'f', c: GRIS });
      if (f.anulada) P.push({ t: 'txt', x: W / 2, y: H / 2, s: 92, v: 'ANULADA', b: true, c: '#c8281e', a: 'm', op: 0.22, rot: 35 });
    });
    return { paginas, letra: ['moderna', 'clasica', 'condensada', 'redonda'].includes(D.letra) ? D.letra : 'moderna', titulo: limpiar(titulo) };
  }

  // --- Salida en SVG ---
  const esc = (s) => String(s).replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x]));
  const r2 = (n) => Math.round(n * 100) / 100;
  function svg(d, logoUrl) {
    const fam = `Hoja-${d.letra}`;
    return d.paginas.map((p, i) => `<svg class="hoja" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(d.titulo)}, página ${i + 1}" font-family="${fam}" style="font-kerning:none;font-variant-ligatures:none">${p.map((e) => {
      const op = e.op ? ` opacity="${e.op}"` : '';
      if (e.t === 'txt') return `<text x="${r2(e.x)}" y="${r2(e.y)}" font-size="${r2(e.s)}"${e.b ? ' font-weight="700"' : ''} fill="${e.c}"${e.a === 'i' ? '' : ` text-anchor="${e.a === 'f' ? 'end' : 'middle'}"`}${op}${e.rot ? ` transform="rotate(${-e.rot} ${e.x} ${e.y})"` : ''} xml:space="preserve">${esc(e.v)}</text>`;
      if (e.t === 'lin') return `<line x1="${r2(e.x1)}" y1="${r2(e.y1)}" x2="${r2(e.x2)}" y2="${r2(e.y2)}" stroke="${e.c}" stroke-width="${e.g}"/>`;
      if (e.t === 'rect') return `<rect x="${r2(e.x)}" y="${r2(e.y)}" width="${r2(e.w)}" height="${r2(e.h)}" fill="${e.fill || 'none'}"${e.borde ? ` stroke="${e.borde}" stroke-width="${e.g}"` : ''}/>`;
      if (e.t === 'sello') {
        const caja = (d, g2, q) => `<rect x="${r2(-e.w / 2 + d)}" y="${r2(-e.h / 2 + d)}" width="${r2(e.w - d * 2)}" height="${r2(e.h - d * 2)}" rx="${q}" fill="none" stroke="${e.c}" stroke-width="${g2}"/>`;
        return `<g transform="translate(${r2(e.cx)} ${r2(e.cy)}) rotate(${-e.rot})" opacity="${e.op}" fill="${e.c}" font-weight="700" text-anchor="middle">${caja(0, 2, 6)}${caja(3.5, 0.75, 3.5)}<text y="${e.l2 ? 2.5 : 6}" font-size="17">${esc(e.l1)}</text>${e.l2 ? `<text y="13.5" font-size="8.5">${esc(e.l2)}</text>` : ''}</g>`;
      }
      return logoUrl ? `<image x="${r2(e.x)}" y="${r2(e.y)}" width="${r2(e.w)}" height="${r2(e.h)}" href="${esc(logoUrl)}"${op}/>` : '';
    }).join('')}</svg>`).join('');
  }

  // --- Navegador: medir, PDF e imprimir ---
  let lienzo;
  function medidor(letra) {
    lienzo ||= document.createElement('canvas').getContext('2d');
    const memo = new Map();
    return (s, tam, b) => {
      const k = (b ? 'b' : 'n') + s; let w = memo.get(k);
      if (w === undefined) { lienzo.font = `${b ? 700 : 400} 100px "Hoja-${letra}"`; if ('fontKerning' in lienzo) lienzo.fontKerning = 'none'; w = lienzo.measureText(s).width / 100; memo.set(k, w); }
      return w * tam;
    };
  }
  async function dibujar(f, n, dis) {
    const letra = completar(dis).letra;
    await Promise.all([400, 700].map((p) => document.fonts.load(`${p} 20px "Hoja-${letra}"`)));
    return armar(f, n, dis, medidor(letra));
  }
  let cargaPdf; const archivos = {};
  const traer = (u) => (archivos[u] ||= fetch(u).then((r) => { if (!r.ok) throw new Error(); return r.arrayBuffer(); }).catch(() => { delete archivos[u]; throw new Error('No se pudo preparar el PDF. Revisa tu internet e inténtalo otra vez.'); }));
  const base64 = (b) => { const a = new Uint8Array(b); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode.apply(null, a.subarray(i, i + 32768)); return btoa(s); };
  async function pdf(d, logoUrl, nombre) {
    cargaPdf ||= new Promise((ok, mal) => { const s = document.createElement('script'); s.src = '/lib/jspdf.js'; s.onload = ok; s.onerror = () => { cargaPdf = null; mal(new Error('No se pudo preparar el PDF. Revisa tu internet e inténtalo otra vez.')); }; document.head.append(s); });
    const conImagen = logoUrl && d.paginas.some((p) => p.some((e) => e.t === 'img'));
    const [, n4, n7, img] = await Promise.all([cargaPdf, traer(`/lib/${d.letra}-400.ttf`), traer(`/lib/${d.letra}-700.ttf`), conImagen ? traer(logoUrl) : null]);
    const doc = new g.jspdf.jsPDF({ unit: 'pt', format: 'letter', compress: true });
    doc.setProperties({ title: nombre });
    for (const [b, est] of [[n4, 'normal'], [n7, 'bold']]) { doc.addFileToVFS(`${est}.ttf`, base64(b)); doc.addFont(`${est}.ttf`, 'hoja', est); }
    const bytes = img && new Uint8Array(img); const tipo = bytes && (bytes[0] === 0x89 ? 'PNG' : 'JPEG');
    d.paginas.forEach((p, i) => {
      if (i) doc.addPage();
      for (const e of p) {
        if (e.op) { doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: e.op })); }
        if (e.t === 'txt') {
          doc.setFont('hoja', e.b ? 'bold' : 'normal'); doc.setFontSize(e.s); doc.setTextColor(e.c);
          let { x, y } = e;
          if (e.rot) { const w = doc.getTextWidth(e.v) / 2; const r = e.rot * Math.PI / 180; x -= w * Math.cos(r); y += w * Math.sin(r); }
          doc.text(e.v, x, y, e.rot ? { angle: e.rot } : { align: { i: 'left', m: 'center', f: 'right' }[e.a] });
        } else if (e.t === 'lin') { doc.setDrawColor(e.c); doc.setLineWidth(e.g); doc.line(e.x1, e.y1, e.x2, e.y2); }
        else if (e.t === 'rect') { if (e.fill) doc.setFillColor(e.fill); if (e.borde) { doc.setDrawColor(e.borde); doc.setLineWidth(e.g); } doc.rect(e.x, e.y, e.w, e.h, e.fill ? (e.borde ? 'FD' : 'F') : 'S'); }
        else if (e.t === 'sello') {
          const ang = e.rot * Math.PI / 180; const co = Math.cos(ang); const se = Math.sin(ang); const g3 = (x, y) => [x * co + y * se, -x * se + y * co];
          const caja = (d, grosor, q) => {
            const x = e.w / 2 - d; const y = e.h / 2 - d; const k = q * 0.5523; const i = g3(-x + q, -y);
            const L = (a, b) => g3(a, b); const C = (...v) => [...g3(v[0], v[1]), ...g3(v[2], v[3]), ...g3(v[4], v[5])];
            doc.setLineWidth(grosor); doc.lines([L(2 * (x - q), 0), C(k, 0, q, q - k, q, q), L(0, 2 * (y - q)), C(0, k, k - q, q, -q, q), L(-2 * (x - q), 0), C(-k, 0, -q, k - q, -q, -q), L(0, -2 * (y - q)), C(0, -k, q - k, -q, q, -q)], e.cx + i[0], e.cy + i[1], [1, 1], 'S', true);
          };
          const letra = (v, s, b) => { doc.setFontSize(s); const p = g3(-doc.getTextWidth(v) / 2, b); doc.text(v, e.cx + p[0], e.cy + p[1], { angle: e.rot }); };
          doc.setDrawColor(e.c); doc.setTextColor(e.c); doc.setFont('hoja', 'bold'); caja(0, 2, 6); caja(3.5, 0.75, 3.5); letra(e.l1, 17, e.l2 ? 2.5 : 6); if (e.l2) letra(e.l2, 8.5, 13.5);
        }
        else if (bytes) doc.addImage(bytes, tipo, e.x, e.y, e.w, e.h, 'logo', 'FAST');
        if (e.op) doc.restoreGraphicsState();
      }
    });
    return new File([doc.output('blob')], `${nombre}.pdf`, { type: 'application/pdf' });
  }
  // Una imagen PNG por hoja, dibujada con las mismas piezas que el PDF.
  async function imagenes(d, logoUrl, nombre) {
    let logo = null;
    if (logoUrl && d.paginas.some((p) => p.some((e) => e.t === 'img'))) { logo = new Image(); logo.src = logoUrl; await logo.decode().catch(() => { throw new Error('No se pudo cargar el logo. Revisa tu internet e inténtalo otra vez.'); }); }
    const E = 2.6; const out = [];
    for (const [i, p] of d.paginas.entries()) {
      const c = document.createElement('canvas'); c.width = Math.round(W * E); c.height = Math.round(H * E);
      const x = c.getContext('2d'); x.scale(E, E); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.imageSmoothingQuality = 'high'; if ('fontKerning' in x) x.fontKerning = 'none';
      const letra = (v, s, b, color, a, px, py) => { x.font = `${b ? 700 : 400} ${s}px "Hoja-${d.letra}"`; x.fillStyle = color; x.textAlign = { i: 'left', m: 'center', f: 'right' }[a]; x.fillText(v, px, py); };
      for (const e of p) {
        x.save(); x.globalAlpha = e.op || 1;
        if (e.t === 'txt') { if (e.rot) { x.translate(e.x, e.y); x.rotate(-e.rot * Math.PI / 180); letra(e.v, e.s, e.b, e.c, e.a, 0, 0); } else letra(e.v, e.s, e.b, e.c, e.a, e.x, e.y); }
        else if (e.t === 'lin') { x.strokeStyle = e.c; x.lineWidth = e.g; x.beginPath(); x.moveTo(e.x1, e.y1); x.lineTo(e.x2, e.y2); x.stroke(); }
        else if (e.t === 'rect') { if (e.fill) { x.fillStyle = e.fill; x.fillRect(e.x, e.y, e.w, e.h); } if (e.borde) { x.strokeStyle = e.borde; x.lineWidth = e.g; x.strokeRect(e.x, e.y, e.w, e.h); } }
        else if (e.t === 'sello') {
          x.translate(e.cx, e.cy); x.rotate(-e.rot * Math.PI / 180); x.strokeStyle = e.c;
          for (const [m, g2, q] of [[0, 2, 6], [3.5, 0.75, 3.5]]) { x.lineWidth = g2; x.beginPath(); x.roundRect(-e.w / 2 + m, -e.h / 2 + m, e.w - m * 2, e.h - m * 2, q); x.stroke(); }
          letra(e.l1, 17, true, e.c, 'm', 0, e.l2 ? 2.5 : 6); if (e.l2) letra(e.l2, 8.5, true, e.c, 'm', 0, 13.5);
        } else if (logo) x.drawImage(logo, e.x, e.y, e.w, e.h);
        x.restore();
      }
      const b = await new Promise((r) => c.toBlob(r, 'image/png')); if (!b) throw new Error('No se pudo preparar la imagen.');
      out.push(new File([b], `${nombre}${d.paginas.length > 1 ? ` hoja ${i + 1}` : ''}.png`, { type: 'image/png' }));
    }
    return out;
  }
  function bajar(archivo) {
    const u = URL.createObjectURL(archivo); const a = document.createElement('a');
    a.href = u; a.download = archivo.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 300000); return u;
  }
  // Una pestaña abierta desde una página restringida (como las de Claude) hereda el bloqueo de descargas e impresión.
  const restringida = () => { try { document.domain = document.domain; return false; } catch { return true; } };
  async function imprimir(d, logoUrl, nombre) {
    document.querySelector('#papel')?.remove();
    const p = document.createElement('div'); p.id = 'papel'; p.innerHTML = svg(d, logoUrl); document.body.append(p);
    if (logoUrl) { const i = new Image(); i.src = logoUrl; await i.decode().catch(() => {}); }
    const antes = document.title; document.title = nombre; // así se llama el archivo si lo guardan como PDF
    addEventListener('afterprint', () => { document.title = antes; }, { once: true });
    await new Promise((r) => setTimeout(r, 60));
    g.print();
  }
  const nombreArchivo = (f, n, d) => limpiar(`${d.titulo} ${numero(f.numero)} ${n.nombre}${f.cliente?.nombre ? ` ${f.cliente.nombre}` : ''}`).replace(/[^\p{L}\p{N} ._-]/gu, ' ').replace(/ +/g, ' ').trim().slice(0, 90);

  const Hoja = { calcular, estado, dinero, numero, fecha, telefono, masMeses, diaDeCobro, nombreMes, sinMes, lineaMes, limpiar, completar, DISENO, armar, svg, dibujar, pdf, imagenes, bajar, restringida, imprimir, nombreArchivo, W, H, M };
  if (typeof module !== 'undefined' && module.exports) module.exports = Hoja; else g.Hoja = Hoja;
})(typeof window !== 'undefined' ? window : globalThis);
