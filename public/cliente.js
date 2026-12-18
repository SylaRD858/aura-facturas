'use strict';
(async () => {
  const $ = (s) => document.querySelector(s); const base = location.pathname.replace(/\/$/, '');
  try {
    const r = await fetch(`${base}/datos`); if (!r.ok) throw new Error();
    const { factura, negocio, diseno } = await r.json();
    const logo = negocio.logo ? `${base}/logo?v=${negocio.logo.v}` : '';
    const d = await Hoja.dibujar(factura, negocio, diseno);
    const nombre = Hoja.nombreArchivo(factura, negocio, d);
    document.title = `${d.titulo} ${Hoja.numero(factura.numero)} de ${negocio.nombre}`; $('#titulo').textContent = `${d.titulo} ${Hoja.numero(factura.numero)}`;
    $('#hojas').innerHTML = Hoja.svg(d, logo);
    if (Hoja.restringida()) { $('#error').textContent = 'Esta pestaña no deja descargar ni imprimir. Copia la dirección y ábrela en una pestaña nueva.'; }
    const con = (b, fn) => { b.disabled = false; b.onclick = async () => { b.disabled = true; $('#error').textContent = ''; try { await fn(); } catch (e) { $('#error').textContent = e.message; } b.disabled = false; }; };
    con($('#imprimir'), () => Hoja.imprimir(d, logo, nombre));
    con($('#bajar'), async () => Hoja.bajar(await Hoja.pdf(d, logo, nombre)));
  } catch { $('#error').textContent = 'No se pudo abrir la factura. Revisa tu internet y recarga la página.'; }
})();
