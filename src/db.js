'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const { telefono } = require('../public/hoja');

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const FACTURAS = `(
  id INTEGER PRIMARY KEY, tipo TEXT NOT NULL DEFAULT 'factura', numero INTEGER NOT NULL, ref TEXT UNIQUE, negocio_id INTEGER NOT NULL REFERENCES negocios(id),
  fecha TEXT NOT NULL, datos TEXT NOT NULL, buscar TEXT, total INTEGER, abono INTEGER DEFAULT 0, anulada INTEGER DEFAULT 0,
  token TEXT UNIQUE, cambiada INTEGER, creada INTEGER, creada_por INTEGER, cambiada_por INTEGER, origen INTEGER, UNIQUE(tipo, numero))`;

function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

function abrir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'facturas.db'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
  const existe = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
  const version = db.prepare('PRAGMA user_version').get().user_version;
  const vieja = version < 2 && existe('facturas');
  if (vieja) { // copia completa antes de cambiar la forma de los datos
    const copia = path.join(dir, 'antes-de-v2.db');
    if (!fs.existsSync(copia)) db.prepare('VACUUM INTO ?').run(copia);
  }
  if (version === 2) { const copia = path.join(dir, 'antes-de-v3.db'); if (!fs.existsSync(copia)) db.prepare('VACUUM INTO ?').run(copia); }
  tx(db, () => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ajustes(clave TEXT PRIMARY KEY, valor TEXT);
      CREATE TABLE IF NOT EXISTS usuarios(
        id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, usuario TEXT NOT NULL UNIQUE, clave TEXT NOT NULL, admin INTEGER DEFAULT 0, quitado INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS sesiones(id TEXT PRIMARY KEY, vence INTEGER);
      CREATE TABLE IF NOT EXISTS negocios(
        id INTEGER PRIMARY KEY, datos TEXT NOT NULL, diseno TEXT, quitado INTEGER DEFAULT 0,
        logo BLOB, logo_tipo TEXT, logo_ancho INTEGER, logo_alto INTEGER, logo_v INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS articulos(
        id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, detalle TEXT DEFAULT '', precio INTEGER DEFAULT 0,
        negocio_id INTEGER REFERENCES negocios(id));
      CREATE TABLE IF NOT EXISTS clientes(
        id INTEGER PRIMARY KEY, clave TEXT NOT NULL UNIQUE, nombre TEXT NOT NULL, telefono TEXT DEFAULT '', rnc TEXT DEFAULT '', correo TEXT DEFAULT '', direccion TEXT DEFAULT '');
      CREATE TABLE IF NOT EXISTS borradores(ref TEXT PRIMARY KEY, tipo TEXT NOT NULL, datos TEXT NOT NULL, usuario_id INTEGER, cambiada INTEGER);
    `);
    if (!db.prepare('PRAGMA table_info(sesiones)').all().some((c) => c.name === 'usuario_id')) db.exec('ALTER TABLE sesiones ADD COLUMN usuario_id INTEGER');
    if (vieja) {
      db.exec(`CREATE TABLE facturas_v2 ${FACTURAS};
        INSERT INTO facturas_v2(id,tipo,numero,ref,negocio_id,fecha,datos,buscar,total,abono,anulada,token,cambiada,creada,creada_por,cambiada_por)
          SELECT id,'factura',numero,ref,negocio_id,fecha,datos,buscar,total,abono,anulada,token,cambiada,cambiada,1,1 FROM facturas;
        DROP TABLE facturas; ALTER TABLE facturas_v2 RENAME TO facturas;`);
      const pon = db.prepare('INSERT OR IGNORE INTO clientes(clave,nombre,telefono,rnc,correo,direccion) VALUES(?,?,?,?,?,?)');
      for (const r of db.prepare('SELECT datos FROM facturas WHERE anulada=0 ORDER BY cambiada DESC').all()) {
        const c = JSON.parse(r.datos).cliente; if (norm(c.nombre)) pon.run(norm(c.nombre), c.nombre, telefono(c.telefono), c.rnc, c.correo, c.direccion);
      }
    }
    // La clave única de antes pasa a ser la del primer usuario, sin cambiarla.
    const c = db.prepare("SELECT valor FROM ajustes WHERE clave='clave'").get();
    if (c) {
      db.prepare("INSERT OR IGNORE INTO usuarios(id,nombre,usuario,clave,admin) VALUES(1,'Eucar','eucar',?,1)").run(c.valor);
      db.exec("UPDATE sesiones SET usuario_id=1 WHERE usuario_id IS NULL; DELETE FROM ajustes WHERE clave='clave'");
    }
    db.exec(`CREATE TABLE IF NOT EXISTS facturas ${FACTURAS};`);
    const columna = (t, c, def) => { if (!db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
    columna('facturas', 'pagada', 'TEXT'); columna('facturas', 'enviada', 'INTEGER'); columna('articulos', 'mensual', 'INTEGER DEFAULT 0');
    // proximo: el mes que toca facturar ('AAAA-MM'). precio vacío: usa el del artículo.
    db.exec(`CREATE TABLE IF NOT EXISTS mensualidades(
      id INTEGER PRIMARY KEY, cliente_id INTEGER NOT NULL REFERENCES clientes(id), articulo_id INTEGER NOT NULL REFERENCES articulos(id), negocio_id INTEGER NOT NULL REFERENCES negocios(id),
      precio INTEGER, dia INTEGER NOT NULL, proximo TEXT NOT NULL, plazo INTEGER, itbis REAL DEFAULT 0, activa INTEGER DEFAULT 1);`);
    db.exec(`
      CREATE INDEX IF NOT EXISTS ix_facturas ON facturas(tipo, negocio_id, numero);
      CREATE INDEX IF NOT EXISTS ix_origen ON facturas(origen);
`);
    // --- Versión 3: inventario, dinero, propiedades e impresoras ---
    for (const [c, d] of [['lleva', 'INTEGER DEFAULT 0'], ['lleva_desde', 'INTEGER'], ['material', 'INTEGER DEFAULT 0'], ['minimo', 'REAL DEFAULT 0'], ['unidad', "TEXT DEFAULT ''"], ['costo', 'REAL DEFAULT 0']]) columna('articulos', c, d);
    columna('usuarios', 'finanzas', 'INTEGER DEFAULT 0');
    db.exec(`
      CREATE TABLE IF NOT EXISTS movimientos(id INTEGER PRIMARY KEY, articulo_id INTEGER NOT NULL REFERENCES articulos(id), cant REAL NOT NULL, tipo TEXT NOT NULL, factura_id INTEGER, fecha TEXT NOT NULL, costo REAL DEFAULT 0, nota TEXT DEFAULT '', usuario_id INTEGER, creada INTEGER);
      CREATE INDEX IF NOT EXISTS ix_mov_articulo ON movimientos(articulo_id, cant);
      CREATE INDEX IF NOT EXISTS ix_mov_factura ON movimientos(factura_id);
      CREATE TABLE IF NOT EXISTS receta(articulo_id INTEGER NOT NULL REFERENCES articulos(id), material_id INTEGER NOT NULL REFERENCES articulos(id), cant REAL NOT NULL, PRIMARY KEY(articulo_id, material_id));
      CREATE TABLE IF NOT EXISTS dinero(id INTEGER PRIMARY KEY, tipo TEXT NOT NULL, monto INTEGER NOT NULL, fecha TEXT NOT NULL, categoria TEXT DEFAULT '', concepto TEXT DEFAULT '', negocio_id INTEGER, origen TEXT DEFAULT '', origen_id INTEGER, antes TEXT, propiedad_id INTEGER, usuario_id INTEGER, creada INTEGER);
      CREATE INDEX IF NOT EXISTS ix_dinero_fecha ON dinero(fecha);
      CREATE INDEX IF NOT EXISTS ix_dinero_origen ON dinero(origen, origen_id);
      CREATE TABLE IF NOT EXISTS fijos(id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, monto INTEGER DEFAULT 0, categoria TEXT DEFAULT '', negocio_id INTEGER, cada TEXT NOT NULL, proximo TEXT NOT NULL, dia INTEGER NOT NULL, activo INTEGER DEFAULT 1);
      CREATE TABLE IF NOT EXISTS deudas(id INTEGER PRIMARY KEY, sentido TEXT NOT NULL, persona TEXT NOT NULL, concepto TEXT DEFAULT '', monto INTEGER NOT NULL, cuota INTEGER DEFAULT 0, cada TEXT, proximo TEXT, dia INTEGER, fecha TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS deuda_pagos(id INTEGER PRIMARY KEY, deuda_id INTEGER NOT NULL REFERENCES deudas(id), monto INTEGER NOT NULL, interes INTEGER DEFAULT 0, fecha TEXT NOT NULL, nota TEXT DEFAULT '');
      CREATE TABLE IF NOT EXISTS guardado(id INTEGER PRIMARY KEY, persona TEXT NOT NULL, telefono TEXT DEFAULT '', nota TEXT DEFAULT '', quitado INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS guardado_movs(id INTEGER PRIMARY KEY, cuenta_id INTEGER NOT NULL REFERENCES guardado(id), monto INTEGER NOT NULL, fecha TEXT NOT NULL, nota TEXT DEFAULT '', usuario_id INTEGER, creada INTEGER);
      CREATE TABLE IF NOT EXISTS propiedades(id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, direccion TEXT DEFAULT '', nota TEXT DEFAULT '', quitado INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS alquileres(id INTEGER PRIMARY KEY, propiedad_id INTEGER NOT NULL REFERENCES propiedades(id), inquilino TEXT NOT NULL, telefono TEXT DEFAULT '', monto INTEGER NOT NULL, dia INTEGER NOT NULL, proximo TEXT NOT NULL, deposito INTEGER DEFAULT 0, activo INTEGER DEFAULT 1);
      CREATE TABLE IF NOT EXISTS rentas(id INTEGER PRIMARY KEY, alquiler_id INTEGER NOT NULL REFERENCES alquileres(id), periodo TEXT NOT NULL, vence TEXT NOT NULL, monto INTEGER NOT NULL, pagado INTEGER DEFAULT 0, concepto TEXT DEFAULT '');
      CREATE UNIQUE INDEX IF NOT EXISTS ix_rentas_mes ON rentas(alquiler_id, periodo) WHERE concepto='';
      CREATE TABLE IF NOT EXISTS renta_pagos(id INTEGER PRIMARY KEY, alquiler_id INTEGER NOT NULL REFERENCES alquileres(id), monto INTEGER NOT NULL, fecha TEXT NOT NULL, nota TEXT DEFAULT '', aplicado TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS impresoras(id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, modelo TEXT DEFAULT '', clase TEXT DEFAULT '', conexion TEXT DEFAULT '', nota TEXT DEFAULT '', uso INTEGER DEFAULT 0, quitado INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS cuidados(id INTEGER PRIMARY KEY, impresora_id INTEGER NOT NULL REFERENCES impresoras(id), nombre TEXT NOT NULL, como TEXT DEFAULT '', dias INTEGER DEFAULT 0, uso INTEGER DEFAULT 0, ultimo TEXT NOT NULL, ultimo_uso INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS cuidados_hechos(id INTEGER PRIMARY KEY, impresora_id INTEGER NOT NULL REFERENCES impresoras(id), nombre TEXT NOT NULL, fecha TEXT NOT NULL, uso INTEGER, costo INTEGER DEFAULT 0, nota TEXT DEFAULT '', usuario_id INTEGER);`);
    if (version < 3) {
      // Los pagos de antes entran con la fecha en que se completaron, o la de la factura.
      db.exec("INSERT INTO dinero(tipo,monto,fecha,categoria,negocio_id,origen,origen_id,usuario_id,creada) SELECT 'entro',abono,COALESCE(pagada,fecha),'Facturas',negocio_id,'factura',id,cambiada_por,cambiada FROM facturas WHERE tipo='factura' AND abono>0");
      // Eucar y Helen ya usaban la app: conservan todo. Con más personas, solo el administrador y Helen.
      db.exec("UPDATE usuarios SET finanzas=1 WHERE admin=1 OR lower(nombre) LIKE '%helen%' OR usuario LIKE '%helen%' OR (SELECT COUNT(*) FROM usuarios WHERE quitado=0)<=2");
    }
    db.exec('PRAGMA user_version=3;');
  });
  return db;
}

module.exports = { abrir, tx, norm };
