import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { nextDueAt } from './review-schedule.js';

const fields = ['kind', 'expression', 'meaning', 'usageRule', 'example'];
const sources = new Set(['manual', 'voice_explicit', 'voice_suggested']);

function validateRecord(input, requestId) {
  if (!input || typeof input !== 'object') throw new TypeError('record must be an object');
  if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 128) {
    throw new TypeError('requestId must be 1–128 characters');
  }
  if (!sources.has(input.source)) throw new TypeError('invalid source');
  for (const field of fields) {
    if (typeof input[field] !== 'string' || !input[field].trim() || input[field].length > 2000) {
      throw new TypeError(`${field} must be 1–2000 characters`);
    }
  }
  if (input.pronunciationTarget != null &&
      (typeof input.pronunciationTarget !== 'string' || input.pronunciationTarget.length > 2000)) {
    throw new TypeError('pronunciationTarget must be at most 2000 characters');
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
      pronunciation_target TEXT,
      usage_due_at TEXT,
      pronunciation_due_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  const existingColumns = new Set(db.prepare('PRAGMA table_info(records)').all().map(row => row.name));
  for (const [column, type] of [
    ['pronunciation_target', 'TEXT'], ['usage_due_at', 'TEXT'], ['pronunciation_due_at', 'TEXT'],
    ['source', "TEXT NOT NULL DEFAULT 'manual'"], ['owner_id', "TEXT NOT NULL DEFAULT 'owner'"],
    ['recall_due_at', 'TEXT'], ['conversation_due_at', 'TEXT'],
    ['last_recall_outcome', 'TEXT'], ['last_conversation_outcome', 'TEXT'],
    ['last_pronunciation_outcome', 'TEXT'],
    ['session_id', 'TEXT'], ['topic', 'TEXT'], ['original_context', 'TEXT'],
    ['initial_review_completed_at', 'TEXT']
  ]) {
    if (!existingColumns.has(column)) db.exec(`ALTER TABLE records ADD COLUMN ${column} ${type}`);
  }
  db.exec(`UPDATE records SET recall_due_at = usage_due_at
    WHERE recall_due_at IS NULL AND usage_due_at IS NOT NULL`);
  db.exec(`CREATE TABLE IF NOT EXISTS attempts (
    id TEXT PRIMARY KEY, record_id TEXT NOT NULL, dimension TEXT NOT NULL,
    outcome TEXT NOT NULL, attempted_at TEXT NOT NULL,
    FOREIGN KEY(record_id) REFERENCES records(id)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS learning_sessions (
    id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE,
    started_at TEXT NOT NULL, ended_at TEXT
  )`);

  const rowToSession = row => row && ({
    id: row.id, startedAt: row.started_at, endedAt: row.ended_at ?? null
  });

  const rowToRecord = row => row && ({
    id: row.id, kind: row.kind, expression: row.expression,
    meaning: row.meaning, usageRule: row.usage_rule, example: row.example,
    pronunciationTarget: row.pronunciation_target ?? null,
    source: row.source, ownerId: row.owner_id,
    recallDueAt: row.recall_due_at ?? null,
    conversationDueAt: row.conversation_due_at ?? null,
    pronunciationDueAt: row.pronunciation_due_at ?? null,
    lastRecallOutcome: row.last_recall_outcome ?? null,
    lastConversationOutcome: row.last_conversation_outcome ?? null,
    lastPronunciationOutcome: row.last_pronunciation_outcome ?? null,
    sessionId: row.session_id ?? null, topic: row.topic ?? null,
    originalContext: row.original_context ?? null,
    initialReviewCompletedAt: row.initial_review_completed_at ?? null,
    createdAt: row.created_at, updatedAt: row.updated_at
  });

  return {
    startLearningSession(requestId, at = new Date().toISOString()) {
      if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 128) {
        throw new TypeError('requestId must be 1–128 characters');
      }
      const startedAt = new Date(at).toISOString();
      db.prepare(`INSERT OR IGNORE INTO learning_sessions (id, request_id, started_at)
        VALUES (?, ?, ?)`).run(randomUUID(), requestId, startedAt);
      return rowToSession(db.prepare('SELECT * FROM learning_sessions WHERE request_id = ?').get(requestId));
    },
    endLearningSession(id, at = new Date().toISOString()) {
      const endedAt = new Date(at).toISOString();
      db.prepare('UPDATE learning_sessions SET ended_at = COALESCE(ended_at, ?) WHERE id = ?')
        .run(endedAt, id);
      const session = db.prepare('SELECT * FROM learning_sessions WHERE id = ?').get(id);
      if (!session) throw new RangeError('session not found');
      return rowToSession(session);
    },
    createRecord(input, requestId) {
      validateRecord(input, requestId);
      if (input.sessionId && !db.prepare('SELECT id FROM learning_sessions WHERE id = ?').get(input.sessionId)) {
        throw new RangeError('session not found');
      }
      for (const name of ['topic', 'originalContext']) {
        if (input[name] != null && (typeof input[name] !== 'string' || input[name].length > 2000)) {
          throw new TypeError(`${name} must be at most 2000 characters`);
        }
      }
      const existing = db.prepare('SELECT * FROM records WHERE request_id = ?').get(requestId);
      if (existing) return rowToRecord(existing);
      const now = new Date().toISOString();
      const id = randomUUID();
      db.prepare(`INSERT OR IGNORE INTO records
        (id, request_id, kind, expression, meaning, usage_rule, example, pronunciation_target, source, owner_id,
         session_id, topic, original_context, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, requestId, ...fields.map(field => input[field].trim()), input.pronunciationTarget?.trim() || null,
          input.source, 'owner', input.sessionId || null, input.topic?.trim() || null,
          input.originalContext?.trim() || null, now, now);
      return rowToRecord(db.prepare('SELECT * FROM records WHERE request_id = ?').get(requestId));
    },
    getRecord(id) { return rowToRecord(db.prepare('SELECT * FROM records WHERE id = ?').get(id)) ?? null; },
    listNewUnreviewed() {
      return db.prepare(`SELECT r.* FROM records r
        JOIN learning_sessions s ON s.id = r.session_id
        WHERE s.ended_at IS NOT NULL AND r.initial_review_completed_at IS NULL
        ORDER BY s.started_at DESC, r.created_at ASC, r.id ASC`).all().map(rowToRecord);
    },
    listRecords() { return db.prepare('SELECT * FROM records ORDER BY created_at DESC, id DESC').all().map(rowToRecord); },
    listAttempts(since = '0000-01-01T00:00:00.000Z') {
      const date = new Date(since);
      if (Number.isNaN(date.getTime())) throw new TypeError('invalid time');
      return db.prepare(`SELECT a.id, a.record_id AS recordId, r.expression, a.dimension, a.outcome,
        a.attempted_at AS attemptedAt FROM attempts a JOIN records r ON r.id = a.record_id
        WHERE a.attempted_at >= ? ORDER BY a.attempted_at DESC, a.id DESC LIMIT 500`)
        .all(date.toISOString());
    },
    recordAttempt(id, dimension, outcome, at) {
      const columns = {
        recall: ['recall_due_at', 'last_recall_outcome'],
        conversation: ['conversation_due_at', 'last_conversation_outcome'],
        pronunciation: ['pronunciation_due_at', 'last_pronunciation_outcome']
      };
      if (!Object.hasOwn(columns, dimension)) throw new TypeError('invalid dimension');
      const dueAt = nextDueAt(outcome, at);
      const record = db.prepare('SELECT * FROM records WHERE id = ?').get(id);
      if (!record) throw new RangeError('record not found');
      if (dimension === 'pronunciation' && !record.pronunciation_target) throw new TypeError('no pronunciation target');
      const attemptedAt = new Date(at).toISOString();
      db.exec('BEGIN');
      try {
        db.prepare(`INSERT INTO attempts (id, record_id, dimension, outcome, attempted_at) VALUES (?, ?, ?, ?, ?)`)
          .run(randomUUID(), id, dimension, outcome, attemptedAt);
        if (dueAt) {
          const [dueColumn, outcomeColumn] = columns[dimension];
          db.prepare(`UPDATE records SET ${dueColumn} = ?, ${outcomeColumn} = ?, updated_at = ? WHERE id = ?`)
            .run(dueAt, outcome, attemptedAt, id);
        }
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      return rowToRecord(db.prepare('SELECT * FROM records WHERE id = ?').get(id));
    },
    listDue(at, limit) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new TypeError('limit must be 1–100');
      const now = new Date(at);
      if (Number.isNaN(now.getTime())) throw new TypeError('invalid time');
      return db.prepare(`SELECT * FROM records WHERE
        recall_due_at IS NULL OR recall_due_at <= ? OR
        conversation_due_at IS NULL OR conversation_due_at <= ? OR
        (pronunciation_target IS NOT NULL AND (pronunciation_due_at IS NULL OR pronunciation_due_at <= ?))
        ORDER BY MIN(
          COALESCE(recall_due_at, created_at),
          COALESCE(conversation_due_at, created_at),
          CASE WHEN pronunciation_target IS NOT NULL
            THEN COALESCE(pronunciation_due_at, created_at)
            ELSE '9999-12-31T23:59:59.999Z' END
        ) ASC, id ASC LIMIT ?`)
        .all(now.toISOString(), now.toISOString(), now.toISOString(), limit).map(rowToRecord);
    },
    close() { db.close(); }
  };
}
