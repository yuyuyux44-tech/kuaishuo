const days = { missed: 1, prompted: 3, independent: 7, flexible: 14 };

export function nextDueAt(outcome, at) {
  if (outcome === 'unassessed') return null;
  if (!Object.hasOwn(days, outcome)) throw new TypeError('invalid outcome');
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) throw new TypeError('invalid attempt time');
  return new Date(date.getTime() + days[outcome] * 86_400_000).toISOString();
}
