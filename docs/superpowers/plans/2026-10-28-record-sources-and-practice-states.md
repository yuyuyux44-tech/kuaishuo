# Record Sources and Practice States Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the existing local notebook so every record has a trustworthy collection source and separately tracks isolated recall, conversation use, and optional pronunciation practice.

**Architecture:** Keep SQLite as the source of truth and evolve the existing schema in place. The store validates source and practice events, the HTTP API exposes the same store objects without inventing platform behavior, and small pure browser helpers turn stored enums into Chinese labels so presentation behavior can be tested without a DOM framework.

**Tech Stack:** Node.js 26+, built-in `node:sqlite`, built-in `node:http`, ES modules, `node:test`, plain HTML/CSS/JavaScript

**Spec:** `docs/superpowers/specs/2026-10-28-personal-cloud-open-source-design.md`

## Global Constraints

- This increment is local-only: `voice_explicit` and `voice_suggested` are simulated record origins until MCP and mobile voice are separately verified.
- The only allowed source values are `manual`, `voice_explicit`, and `voice_suggested`.
- The only allowed practice dimensions are `recall`, `conversation`, and `pronunciation`.
- The existing outcome schedule remains: `missed` = 1 day, `prompted` = 3 days, `independent` = 7 days, `flexible` = 14 days; `unassessed` records an attempt without changing due date or last assessed outcome.
- Existing `usage_due_at` data migrates to `recall_due_at`; migration must not delete legacy data.
- New records use the fixed owner identifier `owner`; this reserves the boundary but does not implement accounts or multi-user behavior.
- Manual notebook submission always writes source `manual`, regardless of any source-shaped browser input.
- Do not change navigation structure, visual styling, cloud deployment, authentication, MCP integration, or ChatGPT behavior in this plan.

## Review Focus

- Opening an existing database that only has `usage_due_at` preserves that schedule as `recallDueAt` — pinned in Task 1 migration tests.
- Invalid or missing source input returns a clear validation failure and creates no record — pinned in Tasks 1 and 3.
- Recording one practice dimension never changes another dimension's outcome or due date — pinned in Task 2.
- The due queue orders by the earliest due practice dimension, including pronunciation — pinned in Task 2.
- Browser-created manual records cannot masquerade as voice-collected records, and unknown stored enums render safely — pinned in Task 4.

---

## File Structure

- `src/learning-records.js`: schema migration, record validation, persistence, practice updates, and due ordering.
- `src/review-schedule.js`: unchanged scheduling policy consumed by the store.
- `src/server.js`: unchanged route shape; validates new store input through existing error handling.
- `public/save-record.js`: builds a trusted manual record input and retains idempotent saving behavior.
- `public/record-presentation.js`: new pure source/status label helpers.
- `public/app.js`: supplies manual origin and displays origin plus separate practice states.
- `src/server.js`: serves the new browser helper module.
- `test/learning-records.test.js`: migration, source, owner, independent state, and queue tests.
- `test/server.test.js`: JSON contract and invalid-source API tests.
- `test/save-record.test.js`: manual-source enforcement test.
- `test/record-presentation.test.js`: presentation mapping and unknown-value fallback tests.
- `README.md`: documents the new local-only data behavior without implying voice integration.

### Task 1: Persist trustworthy record origin and owner

**Files:**
- Modify: `src/learning-records.js`
- Modify: `test/learning-records.test.js`

**Interfaces:**
- Consumes: existing `openStore(dbPath: string)` and `store.createRecord(input, requestId)`.
- Produces: records with `source: 'manual' | 'voice_explicit' | 'voice_suggested'` and `ownerId: 'owner'`; `createRecord` requires `input.source`.

- [ ] **Step 1: Write failing creation and validation tests**

Add tests named `saved records expose their trusted source and fixed owner` and `invalid or missing source is rejected without saving`. Use `{ ...sample, source: 'voice_explicit' }` for the valid case; assert `source === 'voice_explicit'`, `ownerId === 'owner'`, and an empty database after invalid values including `undefined` and `'automatic'`.

- [ ] **Step 2: Run the focused tests and verify failure**

Run: `node --test --test-name-pattern="trusted source|invalid or missing source" test/learning-records.test.js`  
Expected: FAIL because returned records do not have `source`/`ownerId` and source is not validated.

- [ ] **Step 3: Add source and owner schema migration**

In `openStore(dbPath)`, add missing columns `source TEXT NOT NULL DEFAULT 'manual'` and `owner_id TEXT NOT NULL DEFAULT 'owner'`. Extend `rowToRecord` with `source` and `ownerId`. Update `validateRecord` to require one of the three exact source strings, include `source` plus fixed `owner` in new inserts, and add `source: 'manual'` to the shared test fixture so unrelated legacy tests continue exercising valid input.

- [ ] **Step 4: Run the focused tests and verify pass**

Run: `node --test --test-name-pattern="trusted source|invalid or missing source" test/learning-records.test.js`  
Expected: PASS.

- [ ] **Step 5: Write the failing legacy database migration test**

Add `legacy usage due date migrates to recall without data loss`. Create a SQLite database directly with the pre-change `records` columns, insert one row with `usage_due_at = '2026-11-04T10:00:00.000Z'`, close it, open it through `openStore`, and assert the record still exists and `recallDueAt` equals that timestamp.

- [ ] **Step 6: Run the migration test and verify failure**

Run: `node --test --test-name-pattern="legacy usage due" test/learning-records.test.js`  
Expected: FAIL because `recall_due_at` and migration copy do not exist.

- [ ] **Step 7: Implement recall migration without dropping legacy data**

Add nullable `recall_due_at`, `conversation_due_at`, `last_recall_outcome`, `last_conversation_outcome`, and `last_pronunciation_outcome` columns when missing. After column creation, run one idempotent update that copies non-null `usage_due_at` into null `recall_due_at`. Extend `rowToRecord` with camel-cased fields for all five values; stop exposing `usageDueAt` as the canonical field.

- [ ] **Step 8: Run all store tests**

Run: `node --test test/learning-records.test.js`  
Expected: PASS.

- [ ] **Step 9: Commit Task 1**

```bash
git add src/learning-records.js test/learning-records.test.js
git commit -m "feat: track record source and owner"
```

### Task 2: Track recall and conversation practice independently

**Files:**
- Modify: `src/learning-records.js`
- Modify: `test/learning-records.test.js`

**Interfaces:**
- Consumes: `nextDueAt(outcome: string, at: string | Date) -> string | null` and Task 1 record fields.
- Produces: `store.recordAttempt(id, dimension, outcome, at)` for dimensions `recall`, `conversation`, `pronunciation`; returned records expose `recallDueAt`, `conversationDueAt`, `pronunciationDueAt`, `lastRecallOutcome`, `lastConversationOutcome`, and `lastPronunciationOutcome`.

- [ ] **Step 1: Replace usage-only test with failing independent-dimension tests**

Add `recall practice updates only recall state`, `conversation practice updates only conversation state`, and `unassessed attempt changes no due date or last assessed outcome`. For a record with a pronunciation target, assert every non-selected due/outcome field remains unchanged.

- [ ] **Step 2: Run the focused tests and verify failure**

Run: `node --test --test-name-pattern="recall practice|conversation practice|unassessed attempt" test/learning-records.test.js`  
Expected: FAIL because `recall` and `conversation` are not accepted and last outcomes are not stored.

- [ ] **Step 3: Generalize `recordAttempt` to the three dimensions**

Accept exactly `recall`, `conversation`, and `pronunciation`. Map them to their exact due and last-outcome columns. Always insert the attempt history row. For `unassessed`, update neither due date nor last assessed outcome; for other outcomes, update only the selected dimension and `updated_at`. Keep the pronunciation-target guard.

- [ ] **Step 4: Run the focused tests and verify pass**

Run: `node --test --test-name-pattern="recall practice|conversation practice|unassessed attempt" test/learning-records.test.js`  
Expected: PASS.

- [ ] **Step 5: Write failing due-queue coverage**

Add `due queue includes either learning stage`, `due queue prioritizes the earliest dimension`, and `pronunciation due time participates in ordering`. Use at least three records and a limit of `2`; assign later recall dates and earlier conversation/pronunciation dates, then assert returned IDs are ordered by the earliest actual due dimension.

- [ ] **Step 6: Run due-queue tests and verify failure**

Run: `node --test --test-name-pattern="due queue" test/learning-records.test.js`  
Expected: FAIL because the query still uses `usage_due_at` ordering.

- [ ] **Step 7: Update `listDue(at, limit)`**

A record is due when recall or conversation has never been assessed, either due date is at/before `at`, or an existing pronunciation target has never been assessed/is due. Order by the earliest due dimension, treating an unassessed dimension as the record creation time and a missing pronunciation target as non-participating. Keep the existing `1..100` limit validation.

- [ ] **Step 8: Run store and schedule tests**

Run: `node --test test/learning-records.test.js test/review-schedule.test.js`  
Expected: PASS.

- [ ] **Step 9: Commit Task 2**

```bash
git add src/learning-records.js test/learning-records.test.js
git commit -m "feat: separate recall and conversation practice"
```

### Task 3: Expose the new contract through the existing JSON API

**Files:**
- Modify: `test/server.test.js`
- Modify: `src/server.js` only if the existing route wiring fails the new contract

**Interfaces:**
- Consumes: Task 1 `createRecord` input and Task 2 `recordAttempt` dimensions.
- Produces: `POST /api/records` accepts `source`; `POST /api/attempts` accepts the three dimensions; GET endpoints return the new camel-cased fields.

- [ ] **Step 1: Update test fixtures and write failing API contract tests**

Add `source: 'manual'` to the shared record fixture. Add `API rejects an invalid source without creating a record`, `API records recall without changing conversation`, and `API records conversation independently`. Assert HTTP `400` for invalid source and exact returned state fields for valid attempts.

- [ ] **Step 2: Run API tests and verify failure or compatibility gaps**

Run: `node --test test/server.test.js`  
Expected: at least the old `usage` attempt test or new state assertions FAIL until fixtures and route expectations use the new contract.

- [ ] **Step 3: Make the minimal route-level changes**

Keep endpoints and response status codes unchanged. Pass the new record object and dimensions directly to the store. Do not add voice-specific routes or claim that either voice source is connected.

- [ ] **Step 4: Run API tests**

Run: `node --test test/server.test.js`  
Expected: PASS.

- [ ] **Step 5: Commit Task 3**

```bash
git add src/server.js test/server.test.js
git commit -m "test: cover source and practice API contract"
```

### Task 4: Show source and separate states in the notebook

**Files:**
- Create: `public/record-presentation.js`
- Create: `test/record-presentation.test.js`
- Modify: `public/save-record.js`
- Modify: `test/save-record.test.js`
- Modify: `public/app.js`
- Modify: `src/server.js`

**Interfaces:**
- Consumes: API record fields from Tasks 1–3.
- Produces: `sourceLabel(source: string) -> string`, `practiceStateLabel(outcome: string | null, dueAt: string | null) -> string`, and `createManualRecordInput(entries: object) -> object` with forced `source: 'manual'`.

- [ ] **Step 1: Write failing pure presentation tests**

In `test/record-presentation.test.js`, assert exact source labels: `manual` → `手动添加`, `voice_explicit` → `对话中主动保存`, `voice_suggested` → `对话建议后保存`, unknown → `来源未知`. Assert exact practice labels: no outcome → `尚未练习`, `missed` → `未说出`, `prompted` → `提示后说出`, `independent` → `独立说出`, `flexible` → `能在新情境使用`, and unknown → `状态未知`.

- [ ] **Step 2: Run presentation tests and verify failure**

Run: `node --test test/record-presentation.test.js`  
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement `public/record-presentation.js`**

Export the two pure mapping functions. Include the next due date in assessed labels when `dueAt` is non-null, using a deterministic `YYYY-MM-DD` substring rather than locale formatting inside the helper.

- [ ] **Step 4: Run presentation tests and verify pass**

Run: `node --test test/record-presentation.test.js`  
Expected: PASS.

- [ ] **Step 5: Write the failing manual-source trust test**

In `test/save-record.test.js`, import `createManualRecordInput`. Pass entries containing `source: 'voice_explicit'`; assert the result has `source === 'manual'` and preserves the existing form fields.

- [ ] **Step 6: Run the manual-source test and verify failure**

Run: `node --test --test-name-pattern="manual source" test/save-record.test.js`  
Expected: FAIL because the helper does not exist.

- [ ] **Step 7: Implement trusted manual input and wire the UI**

Export `createManualRecordInput(entries)` from `public/save-record.js`; return a shallow copy with `source: 'manual'`. In `public/app.js`, call it on `Object.fromEntries(new FormData(form))`. Import the presentation helpers, show one source badge, and show separate lines for single recall, conversation use, and optional pronunciation state.

- [ ] **Step 8: Serve the new browser module**

Add `/record-presentation.js` to the static asset allowlist in `src/server.js` with JavaScript UTF-8 content type.

- [ ] **Step 9: Run browser-helper and API tests**

Run: `node --test test/save-record.test.js test/record-presentation.test.js test/server.test.js`  
Expected: PASS.

- [ ] **Step 10: Commit Task 4**

```bash
git add public/app.js public/save-record.js public/record-presentation.js src/server.js test/save-record.test.js test/record-presentation.test.js
git commit -m "feat: display record source and practice states"
```

### Task 5: Document and verify the local increment

**Files:**
- Modify: `README.md`
- Modify: `test/skill-scenarios.md`

**Interfaces:**
- Consumes: completed Tasks 1–4.
- Produces: accurate local usage documentation and a manual scenario that does not imply real voice integration.

- [ ] **Step 1: Update documentation**

Document the three source values, explicitly label both voice origins as simulated until MCP validation, explain the two learning stages, and retain the warning that mobile ChatGPT and Alibaba Cloud are not connected. Add a manual scenario that saves one `voice_suggested` test record through the API, reviews recall and conversation separately, and checks the notebook labels.

- [ ] **Step 2: Run the full automated suite**

Run: `npm test`  
Expected: all tests PASS with zero failures.

- [ ] **Step 3: Run the local manual scenario**

Run: `npm start`  
Expected: the notebook opens on `http://127.0.0.1:8787/`; a manually added record shows `手动添加`, `单独复现：尚未练习`, and `对话运用：尚未练习`; refresh and restart preserve the record.

- [ ] **Step 4: Inspect repository safety and scope**

Run: `git status --short` and `git diff --check`  
Expected: only planned files are modified; no credentials, domain-specific private configuration, database files, or real learning data are tracked; diff check reports no whitespace errors.

- [ ] **Step 5: Commit Task 5**

```bash
git add README.md test/skill-scenarios.md
git commit -m "docs: explain local source and practice states"
```

## Self-Review Result

- Spec coverage: this plan deliberately covers implementation order item 1 only. UI information architecture, visual redesign, personal-cloud deployment, MCP/mobile verification, and open-source packaging remain separate future plans.
- Step scan: each task has a red/green test cycle and one independently reviewable deliverable.
- Type consistency: source, owner, dimension, outcome, due-date, and last-outcome names are consistent across store, API, browser helpers, and tests.
- Review focus: all five listed risks have an owning test task.
- Proportion: code bodies are left to the implementer; the plan fixes only interfaces, migrations, exact enums, expected labels, and verification commands.
