async function readResponse(responseOrPromise) {
  const response = await responseOrPromise;
  let body;
  try { body = await response.json(); }
  catch { throw new Error(`backend returned invalid JSON (${response.status})`); }
  if (!response.ok) throw new Error(`backend request failed (${response.status}): ${body?.error ?? 'unknown error'}`);
  return body;
}

export function createApiClient({ baseUrl, token, fetchImpl = fetch }) {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) throw new TypeError('baseUrl is required');
  const origin = new URL(baseUrl);
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  const post = (path, body, requestId) => readResponse(fetchImpl(new URL(path, origin), {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json',
      ...(requestId ? { 'idempotency-key': requestId } : {}) }, body: JSON.stringify(body)
  }));
  const get = (url) => readResponse(fetchImpl(url, { headers }));

  return {
    startLearningSession(requestId, at) { return post('/api/sessions', { at }, requestId); },
    getReviewOverview(at) {
      const url = new URL('/api/review/overview', origin);
      if (at) url.searchParams.set('at', at);
      return get(url);
    },
    startReviewRound({ mode, requestId, at }) {
      return post('/api/review/rounds', { mode, at }, requestId);
    },
    getReviewRound(roundId, cursor = 0, limit = 5, at) {
      const url = new URL(`/api/review/rounds/${encodeURIComponent(roundId)}`, origin);
      url.searchParams.set('cursor', String(cursor));
      url.searchParams.set('limit', String(limit));
      if (at) url.searchParams.set('at', at);
      return get(url);
    },
    recordReviewAnswer({ roundId, requestId, ...input }) {
      return post(`/api/review/rounds/${encodeURIComponent(roundId)}/answers`, input, requestId);
    },
    getReviewProgress(roundId) {
      return get(new URL(`/api/review/rounds/${encodeURIComponent(roundId)}/progress`, origin));
    },
    stopReviewRound(roundId, at) {
      return post(`/api/review/rounds/${encodeURIComponent(roundId)}/stop`, { at });
    },
    proposeRecordRevision(recordId, revision) {
      return post(`/api/records/${encodeURIComponent(recordId)}/revision-proposal`, revision);
    },
    confirmRecordRevision(recordId, revision, requestId) {
      return post(`/api/records/${encodeURIComponent(recordId)}/revisions`, revision, requestId);
    },
    async listDue({ limit, at }) {
      const url = new URL('/api/due', origin);
      url.searchParams.set('limit', String(limit));
      if (at) url.searchParams.set('at', at);
      return readResponse(await fetchImpl(url, { headers }));
    },
    async createRecord(record, requestId) {
      const url = new URL('/api/records', origin);
      return readResponse(await fetchImpl(url, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json', 'idempotency-key': requestId },
        body: JSON.stringify(record)
      }));
    },
    async recordAttempt(input) {
      const url = new URL('/api/attempts', origin);
      return readResponse(await fetchImpl(url, {
        method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(input)
      }));
    }
  };
}
