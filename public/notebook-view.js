export const statusLabels = {
  due: '待复习', prompted: '需要提示', independent: '可独立使用', flexible: '可灵活运用'
};

const examples = {
  chunk: {
    expression: 'figure out', meaning: '弄清楚；想明白',
    example: 'I need to figure out a better way.',
    usageRule: 'figure out + 名词 / how to do something',
    pronunciationTarget: '如：figure out 的连读'
  },
  pattern: {
    expression: 'help somebody do something', meaning: '帮助某人做某事',
    example: 'AI helps me organize my ideas.',
    usageRule: 'help + 人 + 动词原形',
    pronunciationTarget: '如：helps me 的连读'
  },
  word: {
    expression: 'reinforce', meaning: '加强；巩固',
    example: 'Daily practice reinforces my confidence.',
    usageRule: 'reinforce + 名词',
    pronunciationTarget: '没有特别的发音点可留空'
  }
};

export function applyExamplePlaceholders(fields, kind) {
  const selected = examples[kind];
  if (!selected) throw new TypeError('unknown expression kind');
  for (const [name, placeholder] of Object.entries(selected)) fields[name].placeholder = placeholder;
}

export function recordsInRange(records, attempts, range, now = new Date()) {
  if (range === 'all') return records;
  const days = Number(range);
  if (days !== 7 && days !== 30) throw new TypeError('unknown study range');
  const since = new Date(now).getTime() - days * 86400000;
  const practiced = new Set(attempts.filter(attempt => new Date(attempt.attemptedAt).getTime() >= since)
    .map(attempt => attempt.recordId));
  return records.filter(record => new Date(record.createdAt).getTime() >= since || practiced.has(record.id));
}

export function learningState(record, now = new Date()) {
  const current = new Date(now).getTime();
  const due = date => !date || new Date(date).getTime() <= current;
  if (due(record.recallDueAt)) return 'due';
  const recall = record.lastRecallOutcome;
  const conversation = record.lastConversationOutcome;
  if (['missed', 'prompted'].includes(recall) || ['missed', 'prompted'].includes(conversation)) return 'prompted';
  if (conversation === 'flexible' && ['independent', 'flexible'].includes(recall)) return 'flexible';
  return 'independent';
}

export function reviewOverviewLabel(overview, progress) {
  const parts = [`新学待复习 ${overview.newCount}`, `历史到期 ${overview.historicalDueCount}`];
  if (overview.unfinishedRound && progress) parts.push(`本轮已完成 ${progress.passed}/${progress.total}`);
  return parts.join(' · ');
}

export function revisionHistoryLine(revision) {
  return `${revision.before.expression} → ${revision.after.expression} · ${revision.reason}`;
}

export function recordsForState(records, state, now = new Date()) {
  if (!Object.hasOwn(statusLabels, state)) throw new TypeError('unknown study state');
  return records.filter(record => learningState(record, now) === state);
}
