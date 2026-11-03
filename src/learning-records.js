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
  db.exec(`CREATE TABLE IF NOT EXISTS review_rounds (
    id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, mode TEXT NOT NULL,
    started_at TEXT NOT NULL, ended_at TEXT
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS review_items (
    id TEXT PRIMARY KEY, round_id TEXT NOT NULL, record_id TEXT NOT NULL,
    position INTEGER NOT NULL, source TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending',
    UNIQUE(round_id, record_id), UNIQUE(round_id, position),
    FOREIGN KEY(round_id) REFERENCES review_rounds(id), FOREIGN KEY(record_id) REFERENCES records(id)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS review_attempts (
    id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE,
    round_id TEXT NOT NULL, item_id TEXT NOT NULL, outcome TEXT NOT NULL,
    spoken_expression TEXT NOT NULL, attempted_at TEXT NOT NULL,
    FOREIGN KEY(round_id) REFERENCES review_rounds(id), FOREIGN KEY(item_id) REFERENCES review_items(id)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS record_revisions (
    id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, record_id TEXT NOT NULL,
    before_json TEXT NOT NULL, after_json TEXT NOT NULL, reason TEXT NOT NULL,
    changed_at TEXT NOT NULL, FOREIGN KEY(record_id) REFERENCES records(id)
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

  const atIso = value => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) throw new TypeError('invalid time');
    return date.toISOString();
  };
  const newRows = () => db.prepare(`SELECT r.* FROM records r
    JOIN learning_sessions s ON s.id = r.session_id
    WHERE s.ended_at IS NOT NULL AND r.initial_review_completed_at IS NULL
    ORDER BY CASE r.last_recall_outcome WHEN 'missed' THEN 0 WHEN 'prompted' THEN 1 ELSE 2 END,
      s.started_at DESC, r.created_at ASC, r.id ASC`).all();
  const historicalDueRows = at => db.prepare(`SELECT * FROM records
    WHERE (session_id IS NULL OR initial_review_completed_at IS NOT NULL)
      AND (recall_due_at IS NULL OR recall_due_at <= ?)
    ORDER BY CASE last_recall_outcome WHEN 'missed' THEN 0 WHEN 'prompted' THEN 1 ELSE 2 END,
      COALESCE(recall_due_at, created_at) ASC, id ASC`).all(at);
  const reviewItems = roundId => db.prepare(`SELECT r.*, i.id AS item_id, i.record_id,
    i.position, i.source AS review_source, i.state
    FROM review_items i JOIN records r ON r.id = i.record_id
    WHERE i.round_id = ? ORDER BY i.position ASC`).all(roundId).map(row => ({
      id: row.item_id, recordId: row.record_id, position: row.position,
      source: row.review_source, state: row.state, record: rowToRecord(row),
      context: row.original_context || row.example,
      contextIncomplete: !row.original_context
    }));
  const roundView = round => {
    const items = reviewItems(round.id);
    return { roundId: round.id, mode: round.mode, startedAt: round.started_at,
      endedAt: round.ended_at ?? null, items, total: items.length,
      remaining: items.filter(item => item.state !== 'passed').length };
  };
  const reviewProgress = roundId => {
    const round = db.prepare('SELECT * FROM review_rounds WHERE id = ?').get(roundId);
    if (!round) throw new RangeError('round not found');
    const counts = { pending: 0, retry: 0, passed: 0, missed: 0 };
    for (const row of db.prepare('SELECT state FROM review_items WHERE round_id = ?').all(roundId)) counts[row.state]++;
    return { roundId, total: Object.values(counts).reduce((sum, count) => sum + count, 0),
      ...counts, notStarted: counts.pending, remaining: counts.pending + counts.retry + counts.missed,
      endedAt: round.ended_at ?? null };
  };
  const editable = {
    expression: 'expression', meaning: 'meaning', usageRule: 'usage_rule',
    example: 'example', pronunciationTarget: 'pronunciation_target',
    topic: 'topic', originalContext: 'original_context'
  };
  const proposeRevision = (id, revision) => {
    const before = rowToRecord(db.prepare('SELECT * FROM records WHERE id = ?').get(id));
    if (!before) throw new RangeError('record not found');
    if (!revision || typeof revision !== 'object') throw new TypeError('revision must be an object');
    const after = { ...before };
    let changed = false;
    for (const name of Object.keys(editable)) {
      if (revision[name] === undefined) continue;
      if (typeof revision[name] !== 'string' || revision[name].length > 2000 ||
          (fields.includes(name) && !revision[name].trim())) throw new TypeError(`invalid ${name}`);
      after[name] = revision[name].trim() || null;
      if (after[name] !== before[name]) changed = true;
    }
    if (!changed) throw new TypeError('revision has no changes');
    if (typeof revision.reason !== 'string' || !revision.reason.trim() || revision.reason.length > 2000) {
      throw new TypeError('revision reason is required');
    }
    return { before, after, reason: revision.reason.trim() };
  };

  return {
    startLearningSession(requestId, at = new Date().toISOString()) {
      if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 128) {
        throw new TypeError('requestId must be 1–128 characters');
      }
      const startedAt = atIso(at);
      const existing = db.prepare('SELECT * FROM learning_sessions WHERE request_id = ?').get(requestId);
      if (existing) return rowToSession(existing);
      const id = randomUUID();
      db.exec('BEGIN');
      try {
        db.prepare('UPDATE learning_sessions SET ended_at = ? WHERE ended_at IS NULL').run(startedAt);
        db.prepare(`INSERT INTO learning_sessions (id, request_id, started_at)
          VALUES (?, ?, ?)`).run(id, requestId, startedAt);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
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
    proposeRecordRevision(id, revision) { return proposeRevision(id, revision); },
    confirmRecordRevision(id, revision, requestId) {
      if (revision?.confirmed !== true) throw new TypeError('explicit confirmation is required');
      if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 128) throw new TypeError('invalid requestId');
      const existing = db.prepare('SELECT * FROM record_revisions WHERE request_id = ?').get(requestId);
      if (existing) return JSON.parse(existing.after_json);
      const proposal = proposeRevision(id, revision);
      const changedAt = new Date().toISOString();
      db.exec('BEGIN');
      try {
        db.prepare(`UPDATE records SET expression = ?, meaning = ?, usage_rule = ?, example = ?,
          pronunciation_target = ?, topic = ?, original_context = ?, updated_at = ? WHERE id = ?`)
          .run(proposal.after.expression, proposal.after.meaning, proposal.after.usageRule,
            proposal.after.example, proposal.after.pronunciationTarget, proposal.after.topic,
            proposal.after.originalContext, changedAt, id);
        const after = rowToRecord(db.prepare('SELECT * FROM records WHERE id = ?').get(id));
        db.prepare(`INSERT INTO record_revisions
          (id, request_id, record_id, before_json, after_json, reason, changed_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .run(randomUUID(), requestId, id, JSON.stringify(proposal.before), JSON.stringify(after), proposal.reason, changedAt);
        db.exec('COMMIT');
        return after;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    listRecordRevisions(id) {
      if (!db.prepare('SELECT id FROM records WHERE id = ?').get(id)) throw new RangeError('record not found');
      return db.prepare(`SELECT id, before_json, after_json, reason, changed_at
        FROM record_revisions WHERE record_id = ? ORDER BY changed_at DESC, rowid DESC`).all(id)
        .map(row => ({ id: row.id, before: JSON.parse(row.before_json),
          after: JSON.parse(row.after_json), reason: row.reason, changedAt: row.changed_at }));
    },
    listNewUnreviewed() {
      return newRows().map(rowToRecord);
    },
    getReviewOverview(at = new Date().toISOString()) {
      const now = atIso(at);
      const unfinished = db.prepare('SELECT id, mode, started_at FROM review_rounds WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1').get();
      return { newCount: newRows().length, historicalDueCount: historicalDueRows(now).length,
        unfinishedRound: unfinished ? { roundId: unfinished.id, mode: unfinished.mode, startedAt: unfinished.started_at } : null };
    },
    startReviewRound({ mode, requestId, at = new Date().toISOString() }) {
      if (!['partial', 'full'].includes(mode)) throw new TypeError('invalid review mode');
      if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 128) {
        throw new TypeError('requestId must be 1–128 characters');
      }
      const now = atIso(at);
      const existing = db.prepare('SELECT * FROM review_rounds WHERE request_id = ?').get(requestId);
      if (existing) return roundView(existing);
      const unfinished = db.prepare('SELECT * FROM review_rounds WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1').get();
      if (unfinished) return roundView(unfinished);
      const fresh = newRows();
      const older = historicalDueRows(now);
      const chosen = [
        ...fresh.slice(0, mode === 'partial' ? Math.ceil(fresh.length / 3) : undefined).map(row => ({ row, source: 'new' })),
        ...older.slice(0, mode === 'partial' ? 3 : undefined).map(row => ({ row, source: 'historical' }))
      ];
      const roundId = randomUUID();
      db.exec('BEGIN');
      try {
        db.prepare('INSERT INTO review_rounds (id, request_id, mode, started_at) VALUES (?, ?, ?, ?)')
          .run(roundId, requestId, mode, now);
        const insert = db.prepare('INSERT INTO review_items (id, round_id, record_id, position, source) VALUES (?, ?, ?, ?, ?)');
        chosen.forEach(({ row, source }, position) => insert.run(randomUUID(), roundId, row.id, position, source));
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      return roundView(db.prepare('SELECT * FROM review_rounds WHERE id = ?').get(roundId));
    },
    getReviewRound(roundId, cursor = 0, limit = 5, at = null) {
      if (!Number.isInteger(cursor) || cursor < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new TypeError('invalid review page');
      }
      const round = db.prepare('SELECT * FROM review_rounds WHERE id = ?').get(roundId);
      if (!round) throw new RangeError('round not found');
      const items = reviewItems(roundId);
      const timeLimitReached = at != null && new Date(atIso(at)).getTime() - new Date(round.started_at).getTime() >= 9 * 60_000;
      if (timeLimitReached || round.ended_at) {
        return { roundId, total: items.length, items: [], nextCursor: null, timeLimitReached };
      }
      return { roundId, total: items.length, items: items.slice(cursor, cursor + limit),
        nextCursor: cursor + limit < items.length ? cursor + limit : null, timeLimitReached: false };
    },
    getReviewProgress(roundId) { return reviewProgress(roundId); },
    listReviewAttempts(roundId) {
      return db.prepare(`SELECT id, item_id AS itemId, outcome, spoken_expression AS spokenExpression,
        attempted_at AS attemptedAt FROM review_attempts WHERE round_id = ? ORDER BY attempted_at, rowid`)
        .all(roundId);
    },
    recordReviewAnswer({ roundId, itemId, requestId, outcome, spokenExpression, at = new Date().toISOString() }) {
      if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 128) throw new TypeError('invalid requestId');
      if (!['independent', 'prompted', 'missed'].includes(outcome)) throw new TypeError('invalid review outcome');
      if (typeof spokenExpression !== 'string' || spokenExpression.length > 2000) throw new TypeError('invalid spoken expression');
      const attemptedAt = atIso(at);
      const existing = db.prepare('SELECT id FROM review_attempts WHERE request_id = ?').get(requestId);
      if (existing) return reviewProgress(roundId);
      const round = db.prepare('SELECT * FROM review_rounds WHERE id = ?').get(roundId);
      if (!round) throw new RangeError('round not found');
      if (round.ended_at) throw new TypeError('review round has ended');
      const item = db.prepare('SELECT * FROM review_items WHERE id = ? AND round_id = ?').get(itemId, roundId);
      if (!item) throw new RangeError('review item not found');
      if (item.state === 'passed') throw new TypeError('review item already passed');
      const previous = db.prepare('SELECT COUNT(*) AS count FROM review_attempts WHERE item_id = ?').get(itemId).count;
      const effective = outcome === 'missed' ? 'missed' : outcome === 'prompted' || previous > 0 ? 'prompted' : 'independent';
      db.exec('BEGIN');
      try {
        db.prepare(`INSERT INTO review_attempts
          (id, request_id, round_id, item_id, outcome, spoken_expression, attempted_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), requestId, roundId, itemId, outcome, spokenExpression, attemptedAt);
        if (effective === 'missed') {
          db.prepare("UPDATE review_items SET state = 'retry' WHERE id = ?").run(itemId);
        } else {
          const dueAt = nextDueAt(effective, attemptedAt);
          db.prepare("UPDATE review_items SET state = 'passed' WHERE id = ?").run(itemId);
          db.prepare(`UPDATE records SET recall_due_at = ?, last_recall_outcome = ?, updated_at = ?,
            initial_review_completed_at = CASE WHEN session_id IS NOT NULL
              THEN COALESCE(initial_review_completed_at, ?) ELSE initial_review_completed_at END
            WHERE id = ?`).run(dueAt, effective, attemptedAt, attemptedAt, item.record_id);
          db.prepare('INSERT INTO attempts (id, record_id, dimension, outcome, attempted_at) VALUES (?, ?, ?, ?, ?)')
            .run(randomUUID(), item.record_id, 'recall', effective, attemptedAt);
        }
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      return reviewProgress(roundId);
    },
    stopReviewRound(roundId, at = new Date().toISOString()) {
      const stoppedAt = atIso(at);
      const round = db.prepare('SELECT * FROM review_rounds WHERE id = ?').get(roundId);
      if (!round) throw new RangeError('round not found');
      if (round.ended_at) return reviewProgress(roundId);
      db.exec('BEGIN');
      try {
        const retries = db.prepare("SELECT * FROM review_items WHERE round_id = ? AND state = 'retry'").all(roundId);
        for (const item of retries) {
          db.prepare("UPDATE review_items SET state = 'missed' WHERE id = ?").run(item.id);
          db.prepare('UPDATE records SET recall_due_at = ?, last_recall_outcome = ?, updated_at = ? WHERE id = ?')
            .run(nextDueAt('missed', stoppedAt), 'missed', stoppedAt, item.record_id);
          db.prepare('INSERT INTO attempts (id, record_id, dimension, outcome, attempted_at) VALUES (?, ?, ?, ?, ?)')
            .run(randomUUID(), item.record_id, 'recall', 'missed', stoppedAt);
        }
        db.prepare('UPDATE review_rounds SET ended_at = ? WHERE id = ?').run(stoppedAt, roundId);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      return reviewProgress(roundId);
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
