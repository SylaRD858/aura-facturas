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
INSERT INTO ajustes VALUES('iniciado','1'),('siguiente','42'),('clave','sal:cifrada');
INSERT INTO sesiones VALUES('s',99999999999999);
INSERT INTO negocios(datos) VALUES('{"nombre":"AuraArt"}');
INSERT INTO facturas(id,numero,ref,negocio_id,fecha,datos,buscar,total,abono,token,cambiada) VALUES(1,41,'r',1,'2026-12-18','{"fecha":"2026-12-18","vence":"","lineas":[{"nombre":"Sello","detalle":"","cant":2,"precio":45050}],"cliente":{"nombre":"Ana","telefono":"1","rnc":"","correo":"","direccion":""},"descuento":{"tipo":"monto","valor":0},"itbis":0,"nota":""}','ana',90100,100,'tokentokentokentoken',1797624219843);
