const sourceLabels = {
  manual: '手动添加',
  voice_explicit: '对话中主动保存',
  voice_suggested: '对话建议后保存'
};

const outcomeLabels = {
  missed: '未说出',
  prompted: '提示后说出',
  independent: '独立说出',
  flexible: '能在新情境使用'
};

export function sourceLabel(source) {
  return Object.hasOwn(sourceLabels, source) ? sourceLabels[source] : '来源未知';
}

export function practiceStateLabel(outcome, dueAt) {
  if (outcome == null) {
    return dueAt ? `历史结果未记录 · 下次 ${dueAt.slice(0, 10)}` : '尚未练习';
  }
  if (!Object.hasOwn(outcomeLabels, outcome)) return '状态未知';
  const label = outcomeLabels[outcome];
  return dueAt ? `${label} · 下次 ${dueAt.slice(0, 10)}` : label;
}
