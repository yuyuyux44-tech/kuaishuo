export function filterRecords(records, filters = {}) {
  const query = (filters.query ?? '').trim().toLocaleLowerCase();
  const type = filters.type ?? '全部类型';
  const state = filters.state ?? '全部状态';

  return records.filter(record => {
    const searchable = [record.expression, record.meaning, record.example]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase();
    const matchesQuery = !query || searchable.includes(query);
    const matchesType = type === '全部类型' || record.type === type;
    const matchesState = state === '全部状态' || record.state === state;
    return matchesQuery && matchesType && matchesState;
  });
}
