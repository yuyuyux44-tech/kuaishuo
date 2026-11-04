# Review Rounds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist learning sessions and review rounds so the plugin can reliably select, resume, score, and report saved expressions.

**Architecture:** The SQLite backend owns sessions, review queues, attempts, and completion counts. The MCP plugin exposes small operations and guides voice turns. The notebook displays persisted progress. Existing records remain intact.

**Tech Stack:** Node.js 26, `node:sqlite`, `node:test`, MCP SDK, static HTML/CSS/JS.

**Spec:** `docs/superpowers/specs/2026-11-03-review-rounds-design.md`

**Implementation note (2026-11-04):** Local backend, notebook, and plugin integration are implemented and pass automated checks. The installed plugin is 0.2.1. A real GPT Live session is still needed to assess first-turn tool use, turn-taking, and caption/audio limitations.

## Global Constraints

- Do not upload this local test version or personal data to GitHub.
- A review answer in the original context passes if it is natural and conveys the intended meaning; exact wording is unnecessary.
- Partial mode selects `ceil(newUnreviewed / 3)` plus up to three older due items.
- Full mode queues everything but stops offering new questions near 8–9 minutes, targeting under 10 minutes.
- Existing records with missing context use their saved example; no invented original topic.
- Never claim a review is complete from model memory alone.

## Review Focus

- Missing voice-end event: new session versus resumed unfinished review must remain distinct (Task 2 test).
- Duplicate items in new and due queues: show and score once (Task 2 test).
- Legacy records without session/context: preserve and review through example (Task 1 test).
- Interrupted response or repeated tool call: no duplicate attempts (Task 3 test).
- Long queue at time cap: report remaining, do not mark unstarted items complete (Task 3 test).

---

### Task 1: Session-aware records

**Files:** Modify `src/learning-records.js`; test `test/learning-records.test.js`; modify `src/server.js` only for required routes.

**Interfaces:** `startLearningSession(requestId, at) -> session`, `endLearningSession(id, at) -> session`, `createRecord(input, requestId)` accepts optional `sessionId`, `topic`, `originalContext`, and `listNewUnreviewed()` returns persisted records.

- [ ] Write tests for session association, repeated start request, and existing records without context.
- [ ] Run `node --test test/learning-records.test.js`; confirm feature tests fail for missing interfaces.
- [ ] Add additive SQLite tables/columns and minimal store methods; retain existing data.
- [ ] Run focused test and `npm test`; confirm passing.

### Task 2: Persisted review queue and selection

**Files:** Create `src/review-rounds.js` if selection logic warrants its own unit; modify `src/learning-records.js`, `src/server.js`; create `test/review-rounds.test.js`.

**Interfaces:** `getReviewOverview(at) -> {newCount, historicalDueCount, unfinishedRound}`, `startReviewRound({mode, requestId, at}) -> {roundId, items, total, remaining}`, `getReviewRound(roundId, cursor, limit) -> page`.

- [ ] Test partial count, deduplication, historical priority, full queue pagination, and continuation after another learning session.
- [ ] Run focused test; verify expected failures.
- [ ] Implement durable queue and cursor; keep sessions separate from rounds.
- [ ] Run focused test and `npm test`; confirm passing.

### Task 3: Score, retry, resume, and time budget

**Files:** Modify `src/learning-records.js`, `src/review-rounds.js`, `src/server.js`; extend `test/review-rounds.test.js`.

**Interfaces:** `recordReviewAnswer({roundId, itemId, requestId, outcome, spokenExpression, at}) -> progress`, `getReviewProgress(roundId) -> counts`, `stopReviewRound(roundId, at) -> progress`.

- [ ] Test independent answer (7 days), prompted or later retry (3 days), missed (1 day), duplicate submission, and truthful completion counts.
- [ ] Run focused test; verify expected failures.
- [ ] Implement state transitions and persistent attempts; preserve original wrong attempt on later retry.
- [ ] Run focused test and `npm test`; confirm passing.

### Task 4: Plugin and notebook integration

**Files:** Modify `plugin/speaking-chunks/server/api-client.js`, `server/index.js`, `server/tools.js`, `skills/speaking-coach/SKILL.md`, `public/app.js`, `public/index.html`; tests `test/plugin-tools.test.js`, `test/notebook-view.test.js`.

**Interfaces:** MCP tools for overview, start/resume, next review page, record answer, progress; existing save tool accepts session/context. Notebook reads the same stored status.

- [ ] Test tool payloads, confirmation before edit, no invented item, and notebook count display.
- [ ] Run focused tests; verify expected failures.
- [ ] Implement API, MCP, skill instructions, and minimal notebook progress view.
- [ ] Run `npm test`, `npm run build:plugin`, and plugin validation; confirm passing.

### Task 5: Existing record correction and live acceptance

**Files:** Modify `src/learning-records.js`, `src/server.js`, plugin API/tools, notebook detail view; tests `test/learning-records.test.js`, `test/plugin-mcp.test.js`.

**Interfaces:** `proposeRecordRevision(id, revision)` is read-only; `confirmRecordRevision(id, revision, requestId)` updates same record and writes revision history.

- [ ] Test rejection without confirmation, changed record with old version retained, and repeat request idempotence.
- [ ] Run focused tests; verify expected failures.
- [ ] Implement revision path and show history in notebook.
- [ ] Run full tests and inspect an end-to-end round with a temporary database.
- [ ] Manually test GPT Live startup, turn-taking, and interruption; record platform limitations separately from backend results.

## Self-review

Tasks cover session source, selection, durable scoring, UI/plugin, and confirmed revision. The five review-focus risks each have a named test. The voice event and first spoken turn are platform acceptance checks rather than assumed APIs.
