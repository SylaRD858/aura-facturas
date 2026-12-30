'use strict';
// Avisos al teléfono (Web Push). Se manda solo el toque, sin datos; la app los pide después con su sesión.
const crypto = require('node:crypto');
const b64 = (b) => Buffer.from(b).toString('base64url');
// Solo los servicios de los navegadores: el servidor nunca llama a otra dirección que mande la pantalla.
const BUENOS = [/^fcm\.googleapis\.com$/, /^([\w-]+\.)*push\.services\.mozilla\.com$/, /^([\w-]+\.)*push\.apple\.com$/, /^([\w-]+\.)*notify\.windows\.com$/];
const valida = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && !x.port && !x.username && u.length < 1000 && BUENOS.some((r) => r.test(x.hostname)); } catch { return false; } };

module.exports = function avisos(db, { F, mal, ir = fetch }) {
  db.exec('CREATE TABLE IF NOT EXISTS suscripciones(endpoint TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL, creada INTEGER)');
  const q = (s) => db.prepare(s);
  function llaves() { let k = F.ajuste('push'); if (!k) { k = JSON.stringify(crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' })); F.poner('push', k); } const j = JSON.parse(k); return { j, publica: b64(Buffer.concat([Buffer.from([4]), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')])) }; }
  function firma(endpoint) {
    const { j, publica } = llaves(); const t = `${b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: F.ajuste('sitio') || 'https://localhost' }))}`;
    return `vapid t=${t}.${b64(crypto.sign('sha256', Buffer.from(t), { key: crypto.createPrivateKey({ key: j, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }))}, k=${publica}`;
  }
  return {
    publica: () => llaves().publica, valida, firma,
    poner(u, endpoint, sitio) { if (!valida(endpoint)) mal('Este navegador no permite avisos.'); if (sitio) F.poner('sitio', sitio); q('INSERT INTO suscripciones VALUES(?,?,?) ON CONFLICT(endpoint) DO UPDATE SET usuario_id=excluded.usuario_id').run(endpoint, u, Date.now()); return {}; },
    quitar(u, endpoint) { q('DELETE FROM suscripciones WHERE endpoint=? AND usuario_id=?').run(String(endpoint || ''), u); return {}; },
    tiene: (u) => q('SELECT COUNT(*) n FROM suscripciones WHERE usuario_id=?').get(u).n,
    // quienes: ids de usuario. Los teléfonos que ya no existen se borran.
    async tocar(quienes) {
      const l = q('SELECT s.* FROM suscripciones s JOIN usuarios u ON u.id=s.usuario_id WHERE u.quitado=0').all().filter((s) => !quienes || quienes.includes(s.usuario_id)); let bien = 0;
      for (const s of l) try { const r = await ir(s.endpoint, { method: 'POST', headers: { TTL: '43200', Urgency: 'high', Authorization: firma(s.endpoint), 'Content-Length': '0' }, signal: AbortSignal.timeout(15000), redirect: 'error' }); if ([404, 410].includes(r.status)) q('DELETE FROM suscripciones WHERE endpoint=?').run(s.endpoint); else if (r.ok) bien++; } catch { /* sin red: el próximo aviso lo intenta */ }
      return bien;
    },
  };
};
