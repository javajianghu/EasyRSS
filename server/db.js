import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import initSqlJs from 'sql.js';

const require = createRequire(import.meta.url);

export const DEFAULT_PORT = 3900;

export function defaultDataDir() {
  return process.env.EASYRSS_DATA || path.join(os.homedir(), '.easyrss');
}

let _db = null;
let _dataFile = null;
let _dirty = false;
let _saveTimer = null;
let _hooksRegistered = false;

function norm(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'bigint') return Number(v);
  return v;
}

function saveNow() {
  if (!_db || !_dirty || !_dataFile) return;
  const data = Buffer.from(_db.raw.export());
  const tmp = _dataFile + '.tmp';
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, _dataFile);
  _dirty = false;
}

function scheduleSave() {
  _dirty = true;
  if (_saveTimer) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(saveNow, 800);
  _saveTimer.unref();
}

class Stmt {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql;
  }
  _bind(params) {
    const raw = this.db.raw.prepare(this.sql);
    if (params.length === 1 && params[0] && typeof params[0] === 'object' && !Array.isArray(params[0]) && !(params[0] instanceof Uint8Array)) {
      const obj = {};
      for (const [k, v] of Object.entries(params[0])) obj['@' + k] = norm(v);
      raw.bind(obj);
    } else if (params.length) {
      raw.bind(params.map(norm));
    }
    return raw;
  }
  run(...params) {
    const raw = this._bind(params);
    try {
      raw.step();
      const changes = this.db.raw.getRowsModified();
      const idRow = this.db.raw.exec('SELECT last_insert_rowid()');
      const lastInsertRowid = idRow.length ? idRow[0].values[0][0] : 0;
      this.db.markDirty();
      return { changes, lastInsertRowid };
    } finally {
      raw.free();
    }
  }
  get(...params) {
    const raw = this._bind(params);
    try {
      return raw.step() ? raw.getAsObject() : undefined;
    } finally {
      raw.free();
    }
  }
  all(...params) {
    const raw = this._bind(params);
    const rows = [];
    try {
      while (raw.step()) rows.push(raw.getAsObject());
      return rows;
    } finally {
      raw.free();
    }
  }
}

class DB {
  constructor(raw) {
    this.raw = raw;
  }
  prepare(sql) {
    return new Stmt(this, sql);
  }
  exec(sql) {
    this.raw.exec(sql);
    this.markDirty();
  }
  transaction(fn) {
    return (...args) => {
      this.raw.exec('BEGIN');
      try {
        const r = fn(...args);
        this.raw.exec('COMMIT');
        this.markDirty();
        return r;
      } catch (e) {
        this.raw.exec('ROLLBACK');
        throw e;
      }
    };
  }
  markDirty() {
    scheduleSave();
  }
  save() {
    saveNow();
  }
  close() {
    saveNow();
    this.raw.close();
    _db = null;
  }
}

export async function getDb(dataDir = defaultDataDir()) {
  if (_db) return _db;
  fs.mkdirSync(dataDir, { recursive: true });
  _dataFile = path.join(dataDir, 'easyrss.db');
  const sqlJsDir = path.dirname(require.resolve('sql.js'));
  const SQL = await initSqlJs({ locateFile: (f) => path.join(sqlJsDir, f) });
  const raw = fs.existsSync(_dataFile) ? new SQL.Database(fs.readFileSync(_dataFile)) : new SQL.Database();
  _db = new DB(raw);
  _db.raw.exec('PRAGMA foreign_keys = ON');
  migrate(_db);
  if (!_hooksRegistered) {
    _hooksRegistered = true;
    process.on('exit', saveNow);
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
      process.on(sig, () => {
        saveNow();
        process.exit(0);
      });
    }
  }
  return _db;
}

function migrate(db) {
  db.raw.exec(`
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS feeds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      title_custom INTEGER NOT NULL DEFAULT 0,
      site_url TEXT DEFAULT '',
      category_id INTEGER NOT NULL DEFAULT 1 REFERENCES categories(id) ON DELETE RESTRICT,
      last_fetched_at INTEGER,
      error TEXT DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      feed_id INTEGER NOT NULL REFERENCES feeds(id) ON DELETE CASCADE,
      guid TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      link TEXT DEFAULT '',
      author TEXT DEFAULT '',
      excerpt TEXT DEFAULT '',
      image TEXT DEFAULT '',
      content_html TEXT DEFAULT '',
      content_fetched INTEGER NOT NULL DEFAULT 0,
      published_at INTEGER NOT NULL,
      fetched_at INTEGER NOT NULL,
      read_at INTEGER,
      starred INTEGER NOT NULL DEFAULT 0,
      UNIQUE(feed_id, guid)
    );
    CREATE INDEX IF NOT EXISTS idx_articles_pub ON articles(published_at DESC);
    CREATE INDEX IF NOT EXISTS idx_articles_feed ON articles(feed_id, published_at DESC);
    CREATE INDEX IF NOT EXISTS idx_articles_star ON articles(starred, published_at DESC);
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  db.prepare('INSERT OR IGNORE INTO categories (id, name, created_at) VALUES (1, ?, ?)').run('默认分类', Date.now());
  const ins = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  ins.run('theme', 'system');
  ins.run('refreshMinutes', '30');
  ins.run('lastRefreshAt', '0');
  db.markDirty();
}

export function getSetting(db, key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}