import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

const fields = ['kind', 'expression', 'meaning', 'usageRule', 'example'];

function validateRecord(input, requestId) {
  if (!input || typeof input !== 'object') throw new TypeError('record must be an object');
  if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 128) {
    throw new TypeError('requestId must be 1–128 characters');
  }
  for (const field of fields) {
    if (typeof input[field] !== 'string' || !input[field].trim() || input[field].length > 2000) {
      throw new TypeError(`${field} must be 1–2000 characters`);
    }
  }
}

export function openStore(dbPath) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS records (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,
      expression TEXT NOT NULL,
      meaning TEXT NOT NULL,
      usage_rule TEXT NOT NULL,
      example TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  const rowToRecord = row => row && ({
    id: row.id, kind: row.kind, expression: row.expression,
    meaning: row.meaning, usageRule: row.usage_rule, example: row.example,
    createdAt: row.created_at, updatedAt: row.updated_at
  });

  return {
    createRecord(input, requestId) {
      validateRecord(input, requestId);
      const existing = db.prepare('SELECT * FROM records WHERE request_id = ?').get(requestId);
      if (existing) return rowToRecord(existing);
      const now = new Date().toISOString();
      const id = randomUUID();
      db.prepare(`INSERT OR IGNORE INTO records
        (id, request_id, kind, expression, meaning, usage_rule, example, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, requestId, ...fields.map(field => input[field].trim()), now, now);
      return rowToRecord(db.prepare('SELECT * FROM records WHERE request_id = ?').get(requestId));
    },
    getRecord(id) { return rowToRecord(db.prepare('SELECT * FROM records WHERE id = ?').get(id)) ?? null; },
    listRecords() { return db.prepare('SELECT * FROM records ORDER BY created_at DESC, id DESC').all().map(rowToRecord); },
    close() { db.close(); }
  };
}
