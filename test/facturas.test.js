'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { crearServidor } = require('../src/server'); const Hoja = require('../public/hoja');
const nuevo = (t, o = {}) => { const s = crearServidor({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'af-')), ...o }); t.after(() => { try { s.db.close(); } catch { /* ya cerró */ } }); return s; };
const base = (x = {}) => ({ negocio: 1, fecha: '2026-12-18', cliente: { nombre: 'José Pérez', telefono: '809-555-0101' }, lineas: [{ nombre: 'Sello', cant: 2, precio: 45050 }], ...x });

test('cuentas: descuento, ITBIS, abono y cantidades con decimales', () => {
  const f = { lineas: [{ cant: 2.5, precio: 10001 }, { cant: 1, precio: 5000 }], descuento: { tipo: 'pct', valor: 10 }, itbis: 18, abono: 10000 };
  const t = Hoja.calcular(f);
  assert.deepEqual([t.lineas[0], t.subtotal, t.descuento, t.itbis, t.total, t.balance], [25003, 30003, 3000, 4861, 31864, 21864]);
  assert.equal(Hoja.calcular({ lineas: [{ cant: 1, precio: 500 }], descuento: { tipo: 'monto', valor: 900 } }).total, 0);
  assert.equal(Hoja.dinero(-123456789), '-RD$1,234,567.89');
});
test('el número es general para todos los negocios y no se repite', (t) => {
  const { F } = nuevo(t);
  assert.equal(F.datos().negocios.length, 3);
  const a = F.crearFactura(base()); const b = F.crearFactura(base({ negocio: 2 })); const c = F.crearFactura(base({ ref: 'referencia-unica' }));
  assert.deepEqual([a.numero, b.numero, c.numero], [1, 2, 3]);
  assert.equal(F.crearFactura(base({ ref: 'referencia-unica' })).id, c.id, 'guardar dos veces no duplica');
  F.guardarSiguiente({ siguiente: 500 }); assert.equal(F.crearFactura(base()).numero, 500);
  assert.throws(() => F.guardarSiguiente({ siguiente: 500 }), /mayor/);
  assert.throws(() => F.crearFactura(base({ lineas: [] })), /al menos un artículo/); assert.equal(F.datos().siguiente.factura, 501, 'un error no gasta número');
});
test('pagos, anular, borrar y choque entre equipos', (t) => {
  const { F } = nuevo(t); const a = F.crearFactura(base()); assert.equal(a.total, 90100); assert.equal(a.estado, 'pendiente');
  const b = F.abonar(a.id, { abono: 10000, cambiada: a.cambiada }); assert.equal(b.estado, 'abonada');
  assert.throws(() => F.cambiarFactura(a.id, { ...a, cambiada: a.cambiada }), /otro equipo/);
  assert.throws(() => F.abonar(a.id, { abono: 90101, cambiada: b.cambiada }), /mayor/);
  assert.equal(F.abonar(a.id, { abono: 90100, cambiada: b.cambiada }).estado, 'pagada');
  assert.throws(() => F.borrarFactura(a.id), /anular/);
  F.anular(a.id, true); assert.equal(F.lista({}).total, 0); assert.equal(F.lista({ estado: 'anuladas' }).n, 1);
  assert.equal(F.borrarFactura(a.id).siguiente.factura, 1);
});
test('búsqueda, artículos, negocios quitados y clientes', (t) => {
  const { F } = nuevo(t); const a = F.crearFactura(base()); F.crearFactura(base({ negocio: 2, cliente: { nombre: 'Ana 100%' } }));
  for (const q of ['jose perez', '0001', '8095550101', 'sello jose']) assert.equal(F.lista({ q }).facturas[0]?.id, q.includes('jose') || q === '0001' || q.startsWith('809') ? a.id : 0, q);
  assert.equal(F.lista({ q: '100%' }).n, 1); assert.equal(F.lista({ negocio: '2' }).n, 1);
  const x = F.guardarArticulo(0, { nombre: 'Taza', precio: 35000, negocio: 3 }); assert.equal(x.negocio, 3);
  assert.equal(F.quitarNegocio(3, true).borrado, true); assert.equal(F.datos().articulos.find((z) => z.nombre === 'Taza').negocio, null);
  assert.equal(F.quitarNegocio(1, true).borrado, false); assert.throws(() => F.crearFactura(base()), /quitado/); assert.equal(F.factura(a.id).numero, 1);
  assert.deepEqual(F.datos().clientes.map((c) => c.nombre).sort(), ['Ana 100%', 'José Pérez']);
});
test('la hoja: nada se sale del papel, en todos los diseños y con facturas largas', () => {
  const medir = (s, tam, b) => s.length * tam * (b ? 0.56 : 0.52);
  const largo = 'Palabras de relleno para una descripción '.repeat(12);
  for (const modelo of ['clasica', 'franja', 'sencilla']) for (const logo of ['izquierda', 'centro', 'derecha']) for (const tabla of ['cuadros', 'lineas', 'alterna']) for (const n of [1, 12, 25, 90]) {
    const f = { numero: 7, fecha: '2026-12-18', vence: '2027-01-01', cliente: { nombre: 'X'.repeat(120), direccion: largo.slice(0, 200), telefono: '1' }, nota: largo, itbis: 18, abono: 100, descuento: { tipo: 'pct', valor: 5 }, anulada: true,
      lineas: Array.from({ length: n }, (_, i) => ({ nombre: i % 5 ? `Artículo ${i}` : largo.slice(0, 300), detalle: i === 3 ? largo.repeat(2) : '', cant: 1.5, precio: 123456789 })) };
    const d = Hoja.armar(f, { nombre: 'Negocio', lema: largo.slice(0, 120), direccion: largo.slice(0, 200), pago: largo, logo: { ancho: 900, alto: 300 } }, { modelo, logo, tabla, condiciones: largo, ver: { firma: true, marca: true } }, medir);
    const de = `${modelo} ${logo} ${tabla} ${n}`; const todo = d.paginas.flat().filter((e) => e.t === 'txt').map((e) => e.v);
    if (n === 90) assert.ok(d.paginas.length > 2, de);
    for (let i = 1; i < n; i++) if (i % 5) assert.equal(todo.filter((v) => v === `Artículo ${i}`).length, 1, `${de} línea ${i}`);
    const sellos = d.paginas.flat().filter((e) => e.t === 'sello'); assert.equal(sellos.length, 0, 'la anulada no lleva sello');
    const g = Hoja.armar({ ...f, anulada: false, hoy: '2026-12-18' }, { nombre: 'Negocio', pago: n === 12 ? largo : '' }, { modelo, logo, tabla, ver: { firma: n === 25 } }, medir); const z = g.paginas.flat().filter((e) => e.t === 'sello'); assert.equal(z.length, 1, de);
    const m2 = (z[0].h + z[0].w * 0.125) / 2; assert.ok(z[0].cx - z[0].w / 2 >= 39 && z[0].cx + z[0].w / 2 <= 573 && z[0].cy - m2 > 38 && z[0].cy + m2 < 742, `${de} sello ${JSON.stringify(z[0])}`);
    for (const e of d.paginas.flat()) {
      if (e.t === 'txt' && !e.rot) { const w = medir(e.v, e.s, e.b); const x = e.a === 'f' ? e.x - w : e.a === 'm' ? e.x - w / 2 : e.x; assert.ok(x >= 39 && x + w <= 573.5 && e.y <= 753 && e.y > 40, `${de}: ${e.v} x=${x} w=${w} y=${e.y}`); }
      if (e.t === 'rect') assert.ok(e.y + e.h <= 753 && e.h >= 0, de);
    }
  }
  assert.equal(Hoja.limpiar('Cañón 🎉 “hola”'), 'Cañón  “hola”');
  assert.ok(Hoja.svg(Hoja.armar({ numero: 1, lineas: [{ nombre: '<img src=x onerror=1>', cant: 1, precio: 1 }] }, { nombre: 'a"&' }, {}, medir)).includes('&lt;img'));
});
test('por la web: clave, enlace del cliente, logo y permisos', async (t) => {
  const { server } = nuevo(t, { codigoInicial: '1234' }); await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => new Promise((r) => { server.closeAllConnections(); server.close(r); }));
  const o = `http://127.0.0.1:${server.address().port}`; let cookie = '';
  const p = async (met, ruta, d, h = {}) => { const r = await fetch(o + ruta, { method: met, headers: { cookie, ...h }, body: d && (Buffer.isBuffer(d) ? d : JSON.stringify(d)) }); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return { st: r.status, r, j: await r.clone().json().catch(() => null) }; };
  for (const [a, b] of [['GET', '/api/datos'], ['GET', '/api/negocio/1/logo'], ['POST', '/api/factura'], ['GET', '/api/facturas']]) assert.equal((await p(a, b, a === 'POST' ? {} : undefined)).st, 401, b);
  assert.equal((await p('POST', '/api/inicio', { codigo: '9', nombre: 'Eucar', usuario: 'eucar', clave: 'clave-larga' })).st, 403);
  assert.equal((await p('POST', '/api/inicio', { codigo: '1234', nombre: 'Eucar', usuario: 'Eucar', clave: 'clave-larga' })).st, 200);
  assert.equal((await p('POST', '/api/inicio', { codigo: '1234', nombre: 'X', usuario: 'otro', clave: 'otra-clave' })).st, 409);
  assert.equal((await p('POST', '/api/factura', base(), { origin: 'https://malo.com' })).st, 403);
  const uno = cookie; const alta = { nombre: 'Helen', usuario: 'Helen', clave: 'clave-de-helen' };
  assert.equal((await p('POST', '/api/usuario', alta)).j.length, 2); assert.equal((await p('POST', '/api/usuario', alta)).st, 400);
  cookie = ''; assert.equal((await p('POST', '/api/entrar', { usuario: 'helen', clave: 'clave-larga' })).st, 401); assert.equal((await p('POST', '/api/entrar', { usuario: 'nadie', clave: 'clave-larga' })).st, 401);
  assert.equal((await p('POST', '/api/entrar', { usuario: ' HELEN ', clave: 'clave-de-helen' })).st, 200); const dos = cookie;
  for (const [a, b] of [['POST', 'usuario'], ['PUT', 'usuario/1'], ['DELETE', 'usuario/1'], ['GET', 'copia']]) assert.equal((await p(a, `/api/${b}`, a === 'GET' ? undefined : alta)).st, 403, b);
  const suya = (await p('POST', '/api/factura', base({ cliente: { nombre: 'De Helen' } }))).j; assert.equal((await p('GET', `/api/factura/${suya.id}`)).j.creadaPor, 'Helen');
  assert.equal((await p('POST', '/api/clave', { actual: 'clave-de-helen', nueva: 'nueva-de-helen' })).st, 200);
  cookie = dos; assert.equal((await p('GET', '/api/datos')).st, 401, 'la sesión vieja se cierra');
  cookie = uno; assert.equal((await p('GET', '/api/datos')).st, 200); assert.equal((await p('DELETE', '/api/usuario/1')).st, 400);
  const cp = await p('GET', '/api/copia'); assert.equal(Buffer.from(await cp.r.arrayBuffer()).subarray(0, 15).toString(), 'SQLite format 3');
  assert.equal((await p('PUT', '/api/borrador/borrador-prueba', { tipo: 'cotizacion', lineas: [] })).st, 200); assert.equal((await p('PUT', '/api/borrador/x', { lineas: [] })).st, 404);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  assert.equal((await p('PUT', '/api/negocio/1/logo?ancho=1&alto=1', png)).j.logo.ancho, 1);
  assert.equal((await p('PUT', '/api/negocio/1/logo?ancho=1&alto=1', Buffer.from('<svg onload=x>'))).st, 400);
  const f = (await p('POST', '/api/factura', base())).j; const { token } = (await p('POST', `/api/factura/${f.id}/enlace`)).j;
  assert.equal((await p('POST', `/api/factura/${f.id}/enlace`)).j.token, token);
  cookie = '';
  const c = await p('GET', `/f/${token}/datos`); assert.equal(c.j.factura.total, 90100); assert.equal(c.j.factura.token, undefined);
  assert.equal((await p('GET', `/f/${token}/logo`)).r.headers.get('content-type'), 'image/png');
  assert.equal((await p('GET', `/f/${'x'.repeat(20)}/datos`)).st, 404); assert.equal((await p('GET', '/%2e%2e/src/server.js')).st, 404);
});

test('cotizaciones: número aparte y se convierten en una sola factura', (t) => {
  const { F } = nuevo(t); F.crearFactura(base());
  const c = F.crearFactura(base({ tipo: 'cotizacion', abono: 500 })); assert.deepEqual([c.numero, c.abono, c.estado], [1, 0, 'abierta']); assert.equal(F.datos().siguiente.factura, 2);
  assert.throws(() => F.abonar(c.id, { abono: 1, cambiada: c.cambiada }), /pagos/);
  const f = F.crearFactura(base({ origen: c.id })); assert.equal(f.numero, 2); assert.equal(f.origen.numero, 1); assert.equal(F.factura(c.id).facturada.numero, 2);
  assert.throws(() => F.crearFactura(base({ origen: c.id })), /ya se hizo factura/);
  assert.deepEqual([F.lista({ tipo: 'cotizacion' }).n, F.lista({ tipo: 'cotizacion', estado: 'facturadas' }).n, F.lista({ tipo: 'cotizacion', estado: 'abiertas' }).n, F.lista({}).n], [1, 1, 0, 2]);
  F.anular(f.id, true); assert.equal(F.factura(c.id).estado, 'abierta'); const g = F.crearFactura(base({ origen: c.id })); assert.throws(() => F.anular(f.id, false), /otra factura/);
  assert.equal(Hoja.armar(c, { nombre: 'x' }, { titulo: 'Recibo' }, () => 10).titulo, 'Cotización'); assert.ok(g.id);
});
test('todo se guarda: borradores, clientes y artículos', (t) => {
  const { F } = nuevo(t); const ref = 'borrador-uno-1';
  F.guardarBorrador(ref, base({ ref })); assert.equal(F.lista({}).borradores[0].total, 90100); assert.equal(F.borrador(ref).cliente.nombre, 'José Pérez');
  const a = F.crearFactura(base({ ref })); assert.equal(F.lista({}).borradores.length, 0); assert.deepEqual(F.guardarBorrador(ref, base()), { terminado: true }); assert.equal(F.lista({}).borradores.length, 0);
  assert.equal(F.datos().articulos[0].precio, 45050); assert.equal(F.datos().clientes[0].telefono, '(809) 555-0101');
  F.crearFactura(base({ cliente: { nombre: 'jose perez', correo: 'j@x.com' } })); const c = F.datos().clientes; assert.equal(c.length, 1); assert.deepEqual([c[0].telefono, c[0].correo], ['(809) 555-0101', 'j@x.com']);
  F.borrarArticulo(F.datos().articulos[0].id); F.cambiarFactura(a.id, { ...a, lineas: [...a.lineas, { nombre: 'Nuevo', cant: 1, precio: 100 }] }); assert.deepEqual(F.datos().articulos.map((x) => x.nombre), ['Nuevo'], 'lo borrado no vuelve al cambiar la factura');
});
test('actualizar desde la versión anterior conserva todo', async (t) => {
  const { DatabaseSync } = require('node:sqlite'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'af-')); const v = new DatabaseSync(path.join(dir, 'facturas.db'));
  v.exec(fs.readFileSync(path.join(__dirname, 'v1.sql'), 'utf8')); v.close();
  for (const vez of [1, 2]) {
    const s = crearServidor({ dir }); const d = s.F.datos(); const f = s.F.factura(1);
    assert.deepEqual([f.numero, f.total, f.abono, f.token, f.creadaPor, f.tipo], [41, 90100, 100, 'tokentokentokentoken', 'Eucar', 'factura'], `vez ${vez}`);
    assert.equal(d.siguiente.factura, 42); assert.equal(d.clientes[0].nombre, 'Ana'); assert.equal(s.db.prepare('SELECT usuario_id u FROM sesiones').get().u, 1);
    assert.deepEqual({ ...s.db.prepare('SELECT usuario,clave,admin FROM usuarios').get() }, { usuario: 'eucar', clave: 'sal:cifrada', admin: 1 }); s.db.close();
  }
  assert.ok(fs.existsSync(path.join(dir, 'antes-de-v2.db')));
});

test('teléfonos con el formato (829) 340-8040', () => {
  for (const x of ['8293408040', '829-340-8040', '829 340 8040', '1 829 340 8040', '+1 (829) 340-8040', '(829) 340-8040', '829.340.8040']) assert.equal(Hoja.telefono(x), '(829) 340-8040', x);
  assert.equal(Hoja.telefono('8095550199 / 829-555-0123 ext. 4'), '(809) 555-0199 / (829) 555-0123 ext. 4');
  for (const x of ['340-8040', '+34 612345678', '', '82934080401234']) assert.equal(Hoja.telefono(x), x, x);
});

test('sellos según el estado', () => {
  const medir = (t, tam) => t.length * tam * 0.55; const sello = (x, dis) => { const e = Hoja.armar({ numero: 1, fecha: '2026-12-18', hoy: '2026-12-18', cliente: { nombre: 'Ana' }, lineas: [{ nombre: 'A', cant: 1, precio: 10000 }], ...x }, { nombre: 'N' }, dis, medir).paginas.flat().find((z) => z.t === 'sello'); return e && [e.l1, e.l2]; };
  assert.deepEqual(sello({ tipo: 'cotizacion', vence: '2027-01-02' }), ['COTIZACIÓN', 'Válida hasta el 02/01/2027']); assert.deepEqual(sello({ tipo: 'cotizacion', vence: '2026-12-17' }), ['COTIZACIÓN VENCIDA', 'Venció el 17/12/2026']);
  assert.deepEqual(sello({ abono: 10000, pagada: '2026-12-18', vence: '2026-01-01' }), ['PAGADO', '18/12/2026']); assert.deepEqual(sello({ abono: 2500 }), ['ABONADA', 'Falta RD$75.00']); assert.equal(sello({})[0], 'PENDIENTE'); assert.equal(sello({ vence: '2026-12-01' })[0], 'VENCIDA');
  assert.equal(sello({ anulada: true }), undefined); assert.equal(sello({}, { ver: { sello: false } }), undefined);
});
test('pasar una factura a cotización y fecha de pago', (t) => {
  const { F } = nuevo(t); const a = F.crearFactura(base()); const tok = F.enlace(a.id).token; const c = F.aCotizacion(a.id);
  assert.deepEqual([c.tipo, c.numero, c.token, c.estado, c.vence], ['cotizacion', 1, tok, 'abierta', '2027-01-02']); assert.deepEqual(F.datos().siguiente, { factura: 1, cotizacion: 2 }); assert.equal(F.publica(tok).factura.tipo, 'cotizacion');
  const b = F.crearFactura(base({ origen: a.id })); assert.equal(b.numero, 1); assert.throws(() => F.aCotizacion(b.id), /salió de una cotización/);
  const p = F.abonar(b.id, { abono: b.total, cambiada: b.cambiada }); assert.match(p.pagada, /^\d{4}-\d\d-\d\d$/); assert.equal(F.abonar(b.id, { abono: 0, cambiada: p.cambiada }).pagada, '');
});

test('servicios mensuales: facturas solas en su fecha y adelantos', (t) => {
  let hoy = '2026-12-18'; const { F } = nuevo(t, { hoy: () => hoy }); const todas = () => F.lista({}).facturas.map((f) => F.factura(f.id)).reverse(); const ms = () => F.datos().mensualidades;
  assert.deepEqual(['Pago de diciembre', 'Pago', 'Pago de mes de diciembre de 2026', 'Cámaras'].map((n) => Hoja.lineaMes(n, '2027-01')), ['Pago de enero 2027', 'Pago de enero 2027', 'Pago de enero 2027', 'Cámaras de enero 2027']);
  assert.deepEqual([Hoja.diaDeCobro('2027-02', 31), Hoja.diaDeCobro('2028-02', 30), Hoja.masMeses('2026-12', 1), Hoja.masMeses('2027-01', -1)], ['2027-02-28', '2028-02-29', '2027-01', '2026-12']);
  const a = F.guardarArticulo(0, { nombre: 'Pago de diciembre', precio: 100000, mensual: true }); const b = F.guardarArticulo(0, { nombre: 'Monitoreo', precio: 50000, mensual: true });
  assert.equal(F.guardarMensualidad(0, { cliente: 'Ana', telefono: '8295550000', articulo: a.id, negocio: 1, desde: '2026-12-31', plazo: 5 }).hechas, 0);
  assert.throws(() => F.guardarMensualidad(0, { cliente: 'ana', articulo: a.id, negocio: 1, desde: '2026-12-31' }), /ya tiene/); assert.throws(() => F.guardarMensualidad(0, { cliente: 'Luis', articulo: a.id, negocio: 1, desde: '2026-11-30' }), /mes pasado/);
  F.guardarMensualidad(0, { cliente: 'Ana', articulo: b.id, negocio: 1, desde: '2026-12-31', precio: 40000 });
  hoy = '2026-12-30'; assert.equal(F.generar(), 0); hoy = '2026-12-31'; assert.equal(F.generar(), 1); assert.equal(F.generar(), 0, 'no repite');
  let f = todas()[0]; assert.deepEqual([f.lineas.map((l) => l.nombre), f.total, f.fecha, f.vence, f.cliente.telefono, f.sola], [['Pago de diciembre 2026', 'Monitoreo de diciembre 2026'], 140000, '2026-12-31', '2027-01-05', '(829) 555-0000', true]);
  assert.equal(F.lista({}).porEnviar.length, 1); F.enviada(f.id); assert.equal(F.lista({}).porEnviar.length, 0); assert.equal(F.datos().articulos.length, 2, 'los meses no se guardan como artículos');
  assert.equal(ms()[0].debe, 140000); assert.throws(() => F.aCotizacion(f.id), /mensual/); assert.throws(() => F.borrarArticulo(a.id), /1 cliente/); assert.throws(() => F.borrarCliente(1), /mensual/); assert.throws(() => F.quitarNegocio(1, true), /mensuales/);
  // adelanto de 3 meses
  const m = ms()[0]; assert.throws(() => F.adelantar(m.id, { meses: 3, abono: 300001 }), /elige más meses/); const ad = F.adelantar(m.id, { meses: 3, abono: 300000, proximo: m.proximo });
  assert.deepEqual([ad.estado, ad.lineas.map((l) => l.nombre), ad.pagada], ['pagada', ['Pago de enero 2027', 'Pago de febrero 2027', 'Pago de marzo 2027'], '2026-12-31']); assert.deepEqual([ms()[0].adelantado, ms()[0].proxima], ['2027-03', '2027-04-30']); assert.throws(() => F.adelantar(m.id, { meses: 1, abono: 1, proximo: m.proximo }), /otro equipo/);
  const editada = F.cambiarFactura(ad.id, { ...ad, nota: 'Gracias' }); assert.equal(editada.mensual.length, 3);
  // el servidor estuvo apagado enero y febrero: solo el otro servicio se pone al día
  hoy = '2027-03-01'; assert.equal(F.generar(), 2); assert.deepEqual(todas().slice(-2).map((x) => [x.fecha, x.lineas.length, x.total]), [['2027-01-31', 1, 40000], ['2027-02-28', 1, 40000]]);
  // anular el adelanto: marzo, que no ha llegado, vuelve a cobrarse; enero y febrero no
  F.anular(ad.id, true); assert.equal(ms()[0].proximo, '2027-03'); F.anular(ad.id, false); assert.equal(ms()[0].proximo, '2027-04'); F.anular(ad.id, true); hoy = '2027-03-31'; F.generar(); assert.deepEqual(todas().at(-1).lineas.map((l) => l.nombre), ['Pago de marzo 2027', 'Monitoreo de marzo 2027']); assert.throws(() => F.anular(ad.id, false), /marzo 2027 ya se cobró/);
  // adelanto incompleto: queda balance con fecha
  const p = F.adelantar(m.id, { meses: 1, abono: 30000 }); assert.deepEqual([p.estado, p.vence, p.total - p.abono], ['abonada', '2027-04-30', 70000]);
  // pausa
  F.pausarMensualidad(ms()[1].id, false); hoy = '2027-06-15'; F.generar(); const n = F.lista({}).n; F.pausarMensualidad(ms()[1].id, true); assert.equal(ms()[1].proxima, '2027-06-30'); assert.equal(F.lista({}).n, n);
  // precio del artículo y cambio de día
  F.guardarArticulo(a.id, { ...a, precio: 120000 }); assert.equal(ms()[0].cobra, 120000); assert.equal(F.guardarMensualidad(ms()[0].id, { articulo: a.id, negocio: 1, dia: 10, plazo: '' }).hechas, 1); f = todas().at(-1); assert.deepEqual([f.fecha, f.total, f.vence], ['2027-06-10', 120000, '']);
  F.quitarMensualidad(ms()[0].id); assert.equal(ms().length, 1);
});
