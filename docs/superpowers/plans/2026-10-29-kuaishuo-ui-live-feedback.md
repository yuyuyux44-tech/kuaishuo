# 块说正式记录本 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将确认的雾桃粉视觉与真实记录闭环合并，并更新 Live 教学规则。

**Architecture:** 保留现有 Node API、SQLite 和本地 MCP 工具。替换静态页面为四个视图，以现有 API 读取和保存真实数据；通过会话令牌授权。插件 Skill 更新行为，MCP 契约不破坏兼容。

**Tech Stack:** Node.js、SQLite、HTML/CSS/JavaScript、MCP。

**Spec:** `docs/superpowers/specs/2026-10-29-kuaishuo-ui-live-feedback-design.md`

## Global Constraints

- 不提交真实学习数据、密钥、录音。
- 对话收录须明确同意；保存成功须以后端返回为准。
- 界面两色系、轻立体、猫爪光标、响应式与减少动态效果。

## Review Focus

- 无令牌时 API 返回 401，页面不伪装成空记录。
- 筛选与搜索组合后只显示匹配项。
- 近 7 天、近一个月、全部只改变历史记录范围。
- 保存失败后保留表单与幂等键。
- 已有记录仍可被新界面完整显示。

---

### Task 1: 正式页面与交互

**Files:** `public/index.html`, `public/style.css`, `public/app.js`, `src/server.js`, `test/server.test.js`。

- [ ] 写失败测试：正式页面、资源和受保护数据契约。
- [ ] 运行测试确认失败。
- [ ] 实现四视图、筛选、会话令牌、动效与响应式。
- [ ] 运行测试确认通过。

### Task 2: Live 教学规则

**Files:** `skills/speaking-coach/SKILL.md`, `plugin/speaking-chunks/skills/speaking-coach/SKILL.md`, `test/skill-scenarios.md`。

- [ ] 按首轮反馈逐条更新教学场景与插件规则。
- [ ] 核对两个 Skill 版本一致，MCP 契约不扩张。

### Task 3: 验收

**Files:** `public/*`, `plugin/speaking-chunks/*`。

- [ ] 运行全量测试与插件构建。
- [ ] 验证真实库读取数、保存闭环和无令牌错误状态。
- [ ] 在桌面和手机尺寸检查页面与交互。
