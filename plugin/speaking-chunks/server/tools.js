const voiceSources = new Set(['voice_explicit', 'voice_suggested']);

export async function getDueItems(input = {}, client) {
  const limit = input.limit ?? 3;
  if (!Number.isInteger(limit) || limit < 1 || limit > 5) throw new TypeError('limit must be an integer from 1 to 5');
  return client.listDue({ limit, at: input.at });
}

export async function saveExpression(input, client) {
  if (input?.confirmed !== true) throw new TypeError('explicit confirmation is required before saving');
  if (!voiceSources.has(input.source)) throw new TypeError('source must be voice_explicit or voice_suggested');
  if (typeof input.requestId !== 'string' || !input.requestId.trim()) throw new TypeError('requestId is required');
  const { confirmed, requestId, ...record } = input;
  return client.createRecord(record, requestId);
}
