export function createManualRecordInput(entries) {
  return { ...entries, source: 'manual' };
}

export function createRecordSaver({ createKey, post, refresh, setStatus }) {
  let pendingKey = null;
  let inFlight = false;
  return {
    async save(input) {
      if (inFlight) return false;
      inFlight = true;
      pendingKey ??= createKey();
      try {
        await post(input, pendingKey);
        pendingKey = null;
        let refreshed = false;
        try { refreshed = await refresh(); } catch { /* Report as a read failure below. */ }
        setStatus(refreshed ? '已保存。' : '已保存，但列表读取失败，请稍后刷新。');
        return true;
      } catch (error) {
        setStatus(`保存结果未确认：${error.message}。可重试同一条表达。`);
        return false;
      } finally { inFlight = false; }
    }
  };
}
