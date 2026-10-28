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
  return sourceLabels[source] ?? '来源未知';
}

export function practiceStateLabel(outcome, dueAt) {
  if (outcome == null) return '尚未练习';
  const label = outcomeLabels[outcome];
  if (!label) return '状态未知';
  return dueAt ? `${label} · 下次 ${dueAt.slice(0, 10)}` : label;
}
