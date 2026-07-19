const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'studio.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    mode TEXT NOT NULL,
    title TEXT,
    status TEXT DEFAULT 'pending',
    config TEXT,
    output_path TEXT,
    thumbnail_path TEXT,
    metadata TEXT,
    error TEXT,
    credits_used INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  INSERT OR IGNORE INTO settings (key, value) VALUES ('credits', '999999');
`);

// Migrate older DBs that lack new columns
for (const col of [
  ['thumbnail_path', 'TEXT'],
  ['metadata', 'TEXT']
]) {
  try { db.exec(`ALTER TABLE projects ADD COLUMN ${col[0]} ${col[1]}`); } catch (_) {}
}

module.exports = db;
