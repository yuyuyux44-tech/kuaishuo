async function readResponse(response) {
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

  return {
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
