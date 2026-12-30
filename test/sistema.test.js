'use strict';
const test = require('node:test'); const assert = require('node:assert'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const { DatabaseSync } = require('node:sqlite');
const { crearServidor } = require('../src/server'); const { avanzar } = require('../src/comun');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'as-'));
function nuevo(t, o = {}) { const s = crearServidor({ dir: tmp(), ...o }); t.after(() => { try { s.db.close(); } catch { /* ya */ } }); const P = require('../src/propiedades')(s.db, { hoy: o.hoy || (() => new Date().toLocaleDateString('en-CA')), dinero: s.F.D }); const M = require('../src/impresoras')(s.db, { hoy: o.hoy, dinero: s.F.D }); return { ...s, D: s.F.D, I: s.F.I, P, M, borrar: (id) => s.F.D.borrar(id, { propiedades: P }) }; }
const fac = (x = {}) => ({ negocio: 1, fecha: '2026-12-30', cliente: { nombre: 'Ana' }, lineas: [{ nombre: 'Taza', cant: 2, precio: 35000 }], ...x });
const hoy = () => '2026-12-30';

test('la factura descuenta, se corrige al cambiarla, y vuelve al anular', (t) => {
  const { F, I } = nuevo(t, { hoy }); const taza = F.guardarArticulo(0, { nombre: 'Taza', precio: 35000, lleva: true, hay: 10, minimo: 3 }); const hay = () => I.articulo(taza.id).hay; assert.equal(hay(), 10);
  F.crearFactura(fac({ tipo: 'cotizacion' })); assert.equal(hay(), 10, 'la cotización no descuenta');
  let a = F.crearFactura(fac({ ref: 'referencia-1' })); assert.equal(hay(), 8); F.crearFactura(fac({ ref: 'referencia-1' })); assert.equal(hay(), 8, 'guardar dos veces no descuenta dos veces');
  a = F.cambiarFactura(a.id, { ...fac({ lineas: [{ nombre: 'Taza azul de Ana', art: taza.id, cant: 5, precio: 35000 }] }), cambiada: a.cambiada }); assert.equal(hay(), 5, 'sigue siendo la taza elegida');
  a = F.abonar(a.id, { abono: 1000, cambiada: a.cambiada }); assert.equal(hay(), 5);
  F.anular(a.id, true); F.anular(a.id, true); assert.equal(hay(), 10); F.anular(a.id, false); assert.equal(hay(), 5);
  const b = F.crearFactura(fac({ lineas: [{ nombre: 'Banner', art: taza.id, cant: 1, precio: 100 }] })); assert.equal(hay(), 5, 'otro nombre ya no es la taza'); F.crearFactura(fac({ lineas: [{ nombre: 'taza', cant: 7, precio: 1 }] })); assert.equal(hay(), -2); assert.equal(I.bajos()[0].id, taza.id); assert.ok(b.id);
  const c = F.crearFactura(fac()); F.aCotizacion(c.id); assert.equal(hay(), -2, 'pasada a cotización, vuelve');
  F.guardarArticulo(taza.id, { nombre: 'Taza', precio: 36000 }); assert.deepEqual([I.articulo(taza.id).lleva, I.articulo(taza.id).minimo], [1, 3], 'una pantalla vieja no apaga el inventario');
});
test('materiales: bajan con el producto, con decimales; las facturas viejas no descuentan', async (t) => {
  const { F, I } = nuevo(t, { hoy }); const vieja = F.crearFactura(fac()); await new Promise((r) => setTimeout(r, 5));
  const papel = F.guardarArticulo(0, { nombre: 'Papel de sublimar', material: true, hay: 100 }); const vin = F.guardarArticulo(0, { nombre: 'Vinil', material: true, hay: 3, unidad: 'pies' }); const id = F.datos().articulos.find((x) => x.nombre === 'Taza').id;
  F.guardarArticulo(id, { nombre: 'Taza', precio: 35000, lleva: true, hay: 20, receta: [{ id: papel.id, cant: 1 }, { id: vin.id, cant: 0.1 }] }); F.crearFactura(fac({ lineas: [{ nombre: 'Taza', cant: 3, precio: 35000 }] }));
  assert.deepEqual([id, papel.id, vin.id].map((x) => I.articulo(x).hay), [17, 97, 2.7]);
  F.cambiarFactura(vieja.id, { ...fac({ nota: 'x', lineas: [{ nombre: 'Taza', cant: 9, precio: 35000 }] }), cambiada: vieja.cambiada }); assert.equal(I.articulo(id).hay, 17);
  assert.throws(() => F.borrarArticulo(papel.id), /usa este material/); assert.throws(() => F.guardarArticulo(id, { nombre: 'Taza', receta: [{ id, cant: 1 }] }), /sí mismo/);
  F.borrarArticulo(id); F.borrarArticulo(papel.id);
});
test('comprar sube la existencia, el costo y el gasto; borrarlo lo deshace', (t) => {
  const { F, I, D, borrar } = nuevo(t, { hoy }); const a = F.guardarArticulo(0, { nombre: 'Camiseta', lleva: true, hay: 0 }); I.comprar(a.id, { cant: 12, total: 240000, gasto: true }); assert.deepEqual([I.articulo(a.id).hay, I.articulo(a.id).costo], [12, 20000]);
  const m = D.ver(); assert.equal(m.salio, 240000); borrar(m.movimientos[0].id); assert.equal(I.articulo(a.id).hay, 0); assert.equal(D.ver().salio, 0);
  I.contar(a.id, { hay: 7 }); I.perder(a.id, { cant: 2 }); assert.equal(I.articulo(a.id).hay, 5); assert.throws(() => I.contar(a.id, { hay: '' }), /cuántos/); I.contar(a.id, { hay: 0 }); assert.equal(I.articulo(a.id).hay, 0);
});
test('los pagos de facturas entran al dinero una sola vez', (t) => {
  const { F, D, borrar } = nuevo(t, { hoy }); let a = F.crearFactura(fac({ abono: 20000 })); a = F.abonar(a.id, { abono: 70000, cambiada: a.cambiada }); assert.equal(D.ver().entro, 70000); a = F.abonar(a.id, { abono: 60000, cambiada: a.cambiada }); assert.equal(D.ver().entro, 60000);
  assert.throws(() => borrar(D.ver().movimientos[0].id), /factura/); F.anular(a.id, true); assert.equal(D.ver().entro, 0); F.anular(a.id, false); assert.equal(D.ver().entro, 60000); F.anular(a.id, true); F.borrarFactura(a.id); assert.equal(D.ver().movimientos.length, 0);
});
test('fechas que se repiten', () => {
  assert.deepEqual([avanzar('2027-01-31', 'mes', 31), avanzar('2027-02-28', 'mes', 31), avanzar('2026-12-15', 'quincena'), avanzar('2026-12-30', 'quincena'), avanzar('2027-02-15', 'quincena'), avanzar('2027-02-28', 'quincena'), avanzar('2026-12-29', 'semana'), avanzar('2026-12-05', 'ano')], ['2027-02-28', '2027-03-31', '2026-12-30', '2027-01-15', '2027-02-28', '2027-03-15', '2027-01-05', '2027-12-05']);
});
test('gastos fijos y deudas: pagar avanza, borrar devuelve', (t) => {
  const { D, borrar } = nuevo(t, { hoy }); const f = D.guardarFijo(0, { nombre: 'Luz', monto: 300000, cada: 'mes', proximo: '2026-12-31' }); D.pagarFijo(f.id, {}); assert.equal(D.fijos()[0].proximo, '2027-01-31'); assert.throws(() => D.pagarFijo(f.id, { proximo: '2026-12-31' }), /otro equipo/); borrar(D.ver().movimientos[0].id); assert.equal(D.fijos()[0].proximo, '2026-12-31');
  const u = D.guardarFijo(0, { nombre: 'Placa', monto: 1000, cada: 'unico', proximo: '2026-12-30' }); D.pagarFijo(u.id, {}); assert.equal(D.fijos().length, 1);
  const p = D.guardarDeuda(0, { sentido: 'debo', persona: 'Banco', monto: 1000000, cuota: 100000, cada: 'mes', proximo: '2027-01-05' }); let x = D.pagarDeuda(p.id, { monto: 100000, interes: 30000 }); assert.deepEqual([x.falta, x.proximo], [930000, '2027-02-05']);
  assert.throws(() => D.pagarDeuda(p.id, { monto: 930001 }), /más de lo que falta/); assert.throws(() => D.borrarDeuda(p.id), /pagos/); D.borrarPagoDeuda(x.pagos[0].id, borrar); x = D.deudas()[0]; assert.deepEqual([x.falta, x.proximo], [1000000, '2027-01-05']);
  D.guardarDeuda(0, { sentido: 'medeben', persona: 'Pedro', monto: 5000, mover: true }); assert.equal(D.ver().salio, 1000 + 5000);
});
test('dinero guardado: aparte de todo y nunca en negativo', (t) => {
  const { D } = nuevo(t, { hoy }); const g = D.guardarPersona(0, { persona: 'Tía Carmen' }); D.moverGuardado(g.id, { monto: 500000 }); D.moverGuardado(g.id, { monto: 200000, que: 'saca' }); assert.equal(D.persona(g.id).saldo, 300000);
  assert.throws(() => D.moverGuardado(g.id, { monto: 300001, que: 'saca' }), /tanto/); assert.throws(() => D.borrarGuardado(D.persona(g.id).movimientos.find((m) => m.monto > 0).id), /quedaría/); assert.throws(() => D.quitarPersona(g.id), /Todavía/); assert.deepEqual([D.ver().entro, D.ver().salio], [0, 0]);
});
test('alquiler: atrasos, pagos parciales, adelantos y deshacer', (t) => {
  let dia = '2026-12-30'; const { D, P, borrar } = nuevo(t, { hoy: () => dia }); const p = P.guardar(0, { nombre: 'Apto 1' }); const a = P.alquilar(p.id, { inquilino: 'Luis', telefono: '8095550101', monto: 1000000, desde: '2026-11-05' }); const v = () => P.lista()[0].alquiler;
  assert.deepEqual([v().debe, v().atrasado, v().dias], [2000000, 2000000, 55]); let r = P.pagar(a.id, { monto: 1500000 }); assert.deepEqual([r.debe, r.aplicado.map((x) => [x.periodo, x.monto, x.completo])], [500000, [['2026-11', 1000000, true], ['2026-12', 500000, false]]]);
  r = P.pagar(a.id, { monto: 2500000 }); assert.equal(v().debe, 0); assert.equal(v().alDiaHasta, '2027-02'); assert.equal(D.ver().entro, 4000000); dia = '2027-02-10'; assert.equal(v().debe, 0); dia = '2027-03-06'; assert.equal(v().atrasado, 1000000);
  dia = '2026-12-30'; P.borrarPago(r.id, borrar); dia = '2027-01-06'; assert.equal(v().debe, 1500000, 'enero vuelve a deberse');
  P.cambiar(a.id, { inquilino: 'Luis', monto: 1200000, dia: 10 }); assert.throws(() => P.quitar(p.id), /inquilino/); P.terminar(a.id); assert.equal(P.lista()[0].alquiler, null); assert.ok(P.lista()[0].anteriores[0].debe > 0); P.perdonar(a.id); assert.equal(P.lista()[0].anteriores.length, 0);
});
test('propiedades: otros cobros, depósito, gastos y lo que deja', (t) => {
  let dia = '2026-12-30'; const { D, P, borrar } = nuevo(t, { hoy: () => dia }); const p = P.guardar(0, { nombre: 'Casa' }); const a = P.alquilar(p.id, { inquilino: 'Ana', monto: 1000000, desde: '2026-12-15', deposito: 2000000 }); const v = () => P.ver(p.id); assert.equal(D.ver().entro, 0, 'el depósito no es ingreso'); assert.equal(v().alquiler.deposito, 2000000);
  const luz = P.cargo(a.id, { concepto: 'Luz', monto: 150000, vence: '2026-12-10' }); P.cargo(a.id, { concepto: 'Agua', monto: 50000, vence: '2026-12-10' }); assert.equal(v().alquiler.debe, 1200000); assert.deepEqual(P.mes(), { total: 1000000, cobrado: 0 });
  const r = P.pagar(a.id, { monto: 1300000 }); assert.deepEqual(r.aplicado.map((x) => [x.concepto, x.periodo, x.monto]), [['Luz', '2026-12', 150000], ['Agua', '2026-12', 50000], ['', '2026-12', 1000000], ['', '2027-01', 100000]]); assert.throws(() => P.borrarCargo(luz.id), /pago/); assert.equal(v().alquiler.alDiaHasta, '2026-12');
  D.registrar({ monto: 300000, concepto: 'Plomero', categoria: 'Propiedades', propiedad: p.id }); assert.deepEqual([v().cobrado, v().gastado, v().gastos.length], [1300000, 300000, 1]);
  P.borrarPago(r.id, borrar); assert.equal(v().alquiler.debe, 1200000); P.borrarCargo(luz.id); assert.equal(v().alquiler.debe, 1050000); P.cambiar(a.id, { inquilino: 'Ana', monto: 1000000, dia: 15 }); assert.equal(v().alquiler.deposito, 2000000); dia = '2027-01-20'; assert.equal(v().alquiler.debe, 2050000);
  P.terminar(a.id); P.perdonar(a.id); assert.equal(v().anteriores[0].deposito, 2000000, 'el depósito sigue a la vista'); P.devolver(a.id); assert.equal(v().anteriores.length, 0);
});
test('impresoras: toca por días o por uso', (t) => {
  let dia = '2026-12-30'; const { M, D } = nuevo(t, { hoy: () => dia }); const e = M.guardar(0, { nombre: 'Epson', uso: 1000, cuidados: [{ nombre: 'Prueba de boquillas', dias: 7 }, { nombre: 'Limpiar rodillos', uso: 500 }] }); assert.equal(M.tocan().length, 0); dia = '2027-01-06'; assert.equal(M.tocan()[0].nombre, 'Prueba de boquillas'); M.contador(e.id, { uso: 1500 }); assert.equal(M.tocan().length, 2);
  for (const c of M.tocan()) M.hecho(c.id, { costo: 5000 }); assert.equal(M.tocan().length, 0); assert.equal(M.historial(e.id).length, 2); assert.equal(D.ver().salio, 10000); assert.throws(() => M.contador(e.id, { uso: 10 }), /1500/); assert.throws(() => M.agregarCuidado(e.id, { nombre: 'x' }), /cada cuántos/);
});
test('al actualizar: copia, pagos viejos, permiso, Sombrero Activo queda y AuraSmart sale', (t) => {
  const dir = tmp(); let s = crearServidor({ dir }); s.F.guardarNegocio(3, { nombre: 'AuraSmart Solar' }); const a = s.F.crearFactura(fac({ negocio: 3, abono: 70000 })); s.db.exec("INSERT INTO usuarios(id,nombre,usuario,clave,admin) VALUES(1,'Eucar','eucar','x',1),(2,'Helen','helen','x',0); DELETE FROM ajustes WHERE clave='sin_smart'; DELETE FROM dinero; PRAGMA user_version=2;"); s.db.close();
  s = crearServidor({ dir }); t.after(() => s.db.close()); const n = s.F.datos().negocios; assert.deepEqual(n.map((x) => [x.nombre, x.quitado]), [['AuraArt', false], ['Sombrero Activo', false], ['AuraSmart Solar', true]]); assert.equal(s.F.factura(a.id).total, 70000); assert.equal(s.F.D.ver('2026-12').entro, 70000); assert.ok(fs.existsSync(path.join(dir, 'antes-de-v3.db'))); assert.equal(s.db.prepare('SELECT COUNT(*) n FROM usuarios WHERE finanzas=1').get().n, 2);
  s.F.quitarNegocio(3, false); s.db.close(); s = crearServidor({ dir }); assert.equal(s.F.datos().negocios[2].quitado, false, 'si lo recupera, no se vuelve a quitar'); assert.equal(s.F.D.ver('2026-12').entro, 70000, 'los pagos viejos entran una vez'); assert.ok(new DatabaseSync(path.join(dir, 'antes-de-v3.db')));
});
test('lo privado: el servidor no lo entrega sin permiso', async (t) => {
  const llamadas = []; const s = nuevo(t, { hoy, irA: async (u) => { llamadas.push(u); return { ok: true, status: 201 }; } }); await new Promise((r) => s.server.listen(0, '127.0.0.1', r)); t.after(() => s.server.close()); const U = `http://127.0.0.1:${s.server.address().port}/api/`;
  const pide = async (g, met, r, d) => { const x = await fetch(U + r, { method: met, headers: { cookie: g, 'Content-Type': 'application/json' }, body: d && JSON.stringify(d) }); return { st: x.status, g: x.headers.get('set-cookie')?.split(';')[0], j: await x.json() }; };
  const adm = (await pide('', 'POST', 'inicio', { nombre: 'Eucar', usuario: 'eucar', clave: 'clave-larga-1' })).g; const us = (await pide(adm, 'POST', 'usuario', { nombre: 'Rosa', usuario: 'rosa', clave: 'clave-larga-2' })).j; const ro = (await pide('', 'POST', 'entrar', { usuario: 'rosa', clave: 'clave-larga-2' })).g;
  await pide(adm, 'POST', 'fijo', { nombre: 'Luz', monto: 100, proximo: '2026-12-30' }); assert.equal((await pide(adm, 'GET', 'inicio')).j.avisos.length, 1);
  for (const [m, r] of [['GET', 'dinero'], ['POST', 'dinero'], ['GET', 'guardado/1'], ['GET', 'propiedades'], ['POST', 'fijo'], ['DELETE', 'guardadomov/1'], ['GET', 'rentapago/1'], ['DELETE', 'deudapago/1'], ['POST', 'alquiler/1/pago'], ['GET', 'propiedad/1'], ['DELETE', 'cargo/1']]) assert.equal((await pide(ro, m, r, m === 'POST' ? {} : undefined)).st, 403, r);
  const i = (await pide(ro, 'GET', 'inicio')).j; assert.equal(i.avisos.length, 0); assert.equal(i.guardado, undefined); assert.equal(i.debo, undefined); assert.deepEqual((await pide(ro, 'GET', 'cobrar')).j.alquileres, []);
  await pide(adm, 'PUT', `usuario/${us.find((x) => x.usuario === 'rosa').id}`, { nombre: 'Rosa', usuario: 'rosa', finanzas: true }); assert.equal((await pide(ro, 'GET', 'dinero')).st, 200);
  const im = await pide(adm, 'POST', 'impresora', { nombre: 'Epson', cuidados: [{ nombre: 'Limpiar', dias: 5 }] }); assert.equal(im.st, 200); assert.equal((await pide(adm, 'GET', 'impresoras')).j[0].cuidados.length, 1);
  assert.equal((await pide(adm, 'POST', 'aviso', { endpoint: 'https://malo.example/x' })).st, 400); await pide(adm, 'POST', 'aviso', { endpoint: 'https://web.push.apple.com/abc' }); assert.equal((await pide(adm, 'POST', 'avisoprueba')).j.enviados, 1); assert.equal(llamadas.length, 1); const av = (await pide(adm, 'GET', 'avisos')).j; assert.match(av.texto, /1 pago/); assert.doesNotMatch(av.texto, /RD\$/);
});
