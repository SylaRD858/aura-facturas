'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function abrir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'facturas.db'));
  db.exec(`
    PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS ajustes(clave TEXT PRIMARY KEY, valor TEXT);
    CREATE TABLE IF NOT EXISTS sesiones(id TEXT PRIMARY KEY, vence INTEGER);
    CREATE TABLE IF NOT EXISTS negocios(
      id INTEGER PRIMARY KEY, datos TEXT NOT NULL, diseno TEXT, quitado INTEGER DEFAULT 0,
      logo BLOB, logo_tipo TEXT, logo_ancho INTEGER, logo_alto INTEGER, logo_v INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS articulos(
      id INTEGER PRIMARY KEY, nombre TEXT NOT NULL, detalle TEXT DEFAULT '', precio INTEGER DEFAULT 0,
      negocio_id INTEGER REFERENCES negocios(id));
    CREATE TABLE IF NOT EXISTS facturas(
      id INTEGER PRIMARY KEY, numero INTEGER NOT NULL UNIQUE, ref TEXT UNIQUE, negocio_id INTEGER NOT NULL REFERENCES negocios(id),
      fecha TEXT NOT NULL, datos TEXT NOT NULL, buscar TEXT, total INTEGER, abono INTEGER DEFAULT 0, anulada INTEGER DEFAULT 0,
      token TEXT UNIQUE, cambiada INTEGER);
    CREATE INDEX IF NOT EXISTS ix_facturas ON facturas(negocio_id, numero);
  `);
  return db;
}

function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

module.exports = { abrir, tx, norm };
