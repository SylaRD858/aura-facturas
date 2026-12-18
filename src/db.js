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
      PRAGMA user_version=2;`);
  });
  return db;
}

module.exports = { abrir, tx, norm };
