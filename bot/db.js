const fs = require('fs');
const { DB_FILE } = require('./config');

let loaded = { users: {}, manga: {} };
try {
  loaded = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
} catch {}

const db = loaded;
db.users ??= {};
db.manga ??= {};
db.mal ??= {};
db.settings ??= { public: true, banned: [] };

for (const jid of Object.keys(db.users)) {
  if (jid.endsWith('@c.us')) {
    db.users[jid.replace('@c.us', '@s.whatsapp.net')] = db.users[jid];
    delete db.users[jid];
  }
}

const saveDb = () => fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
const userOf = (jid) => (db.users[jid] ??= { favs: {} });

module.exports = { db, saveDb, userOf };
