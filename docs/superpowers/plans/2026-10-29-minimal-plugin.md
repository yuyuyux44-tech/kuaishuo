# 词块开口说最小插件 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把现有教学规则和两个后端动作打包为一个可在电脑端端到端验证的“词块开口说”本地插件。

**Architecture:** 插件内的 Skill 负责教学流程，stdio MCP 适配层把工具调用转换为现有 Node HTTP API 请求；MCP 层不直接访问 SQLite。后端地址与令牌通过环境变量注入，为下一阶段切换到阿里云 HTTPS 服务保留边界。

**Tech Stack:** Node.js 26、Agent Plugins 1.0、MCP SDK、现有 HTTP API、SQLite、Node 内置测试框架

**Spec:** `docs/superpowers/specs/2026-10-29-minimal-plugin-design.md`

## Global Constraints

- 对外只有一个“词块开口说”插件，`SKILL.md` 是插件内部组件。
- 第一阶段仅供项目发起人本人使用，不开发多人账号或公共托管。
- 未经用户确认不得写入；工具层必须校验 `confirmed === true`。
- 插件/MCP 只调用数据服务，不直接操作 SQLite。
- 不保存完整对话或录音，不承诺精确声学评分。
- 密钥、真实学习数据和数据库文件不得进入 Git。
- 插件名称使用 `speaking-chunks`，版本从 `0.1.0` 开始。

## Review Focus

- 后端离线或返回非 JSON 时，工具必须失败且不得声称已保存——Task 2 覆盖。
- `confirmed` 缺失、为字符串或为 `false` 时，不能发出写请求——Task 2 覆盖。
- `limit` 为小数、0 或大于 5 时必须拒绝——Task 2 覆盖。
- 相同 `requestId` 重试不得产生重复记录——Task 3 端到端测试覆盖。
- 插件包不得包含令牌、数据库、依赖目录或无关文件——Task 4 清单检查覆盖。

---

### Task 1: 为后端 API 增加插件认证边界

**Files:**
- Modify: `src/server.js`
- Modify: `src/start.js`
- Test: `test/plugin-auth.test.js`

**Interfaces:**
- Consumes: 现有 `createRequestHandler(store)` 和 `/api/due`、`/api/records`。
- Produces: `createRequestHandler(store, options)`，其中 `options.apiToken?: string`；配置令牌时要求 `Authorization: Bearer <token>`。

- [ ] **Step 1: 写失败测试**：覆盖未配置令牌保持本地兼容、配置后缺失或错误令牌返回 401、正确令牌正常访问。
- [ ] **Step 2: 运行 `node --test test/plugin-auth.test.js`**，确认因认证尚未实现而失败。
- [ ] **Step 3: 最小实现认证边界**，使用常量时间比较；401 只返回通用错误。
- [ ] **Step 4: 让 `src/start.js` 从 `SPEAKING_COACH_API_TOKEN` 读取令牌**，不提供默认密钥。
- [ ] **Step 5: 运行目标测试和 `npm test`**，预期全部通过。
- [ ] **Step 6: 提交**：`feat: protect plugin api with bearer token`。

### Task 2: 实现可测试的插件工具客户端

**Files:**
- Create: `plugin/speaking-chunks/server/api-client.js`
- Create: `plugin/speaking-chunks/server/tools.js`
- Test: `test/plugin-tools.test.js`

**Interfaces:**
- Consumes: `SPEAKING_COACH_API_URL`、可选 `SPEAKING_COACH_API_TOKEN`、现有 REST API。
- Produces: `createApiClient({ baseUrl, token, fetchImpl })`；`getDueItems(input, client)`；`saveExpression(input, client)`。

- [ ] **Step 1: 写失败测试**：验证 limit 1–5、严格确认、允许的 source、Bearer 头、错误响应和非 JSON 响应。
- [ ] **Step 2: 运行 `node --test test/plugin-tools.test.js`**，确认模块不存在或行为缺失导致失败。
- [ ] **Step 3: 实现 `createApiClient`**，只负责 HTTP、JSON 和稳定错误转换。
- [ ] **Step 4: 实现 `getDueItems` 与 `saveExpression`**，在任何写请求发出前完成输入校验。
- [ ] **Step 5: 运行目标测试和 `npm test`**，预期全部通过。
- [ ] **Step 6: 提交**：`feat: add confirmed plugin record tools`。

### Task 3: 建立 MCP stdio 入口与端到端测试

**Files:**
- Create: `plugin/speaking-chunks/server/index.js`
- Modify: `package.json`
- Modify: `package-lock.json`
- Test: `test/plugin-mcp.test.js`

**Interfaces:**
- Consumes: Task 2 的 `getDueItems`、`saveExpression`。
- Produces: 名为 `get_due_items` 和 `save_expression` 的两个 MCP 工具；stdio 为协议输出，诊断信息只写 stderr。

- [ ] **Step 1: 安装固定版本 MCP SDK，并写失败的工具发现与调用测试**。
- [ ] **Step 2: 运行 `node --test test/plugin-mcp.test.js`**，确认缺少 MCP 入口导致失败。
- [ ] **Step 3: 实现 stdio MCP 服务器**，工具说明明确“保存前必须得到用户确认”。
- [ ] **Step 4: 增加真实本地后端端到端测试**：读取到期项、确认保存、重复 requestId 仍只有一条、未确认不写入。
- [ ] **Step 5: 运行目标测试和 `npm test`**，预期全部通过。
- [ ] **Step 6: 提交**：`feat: expose speaking coach mcp tools`。

### Task 4: 组装并验证插件包

**Files:**
- Create: `plugin/speaking-chunks/plugin.json`
- Create: `plugin/speaking-chunks/mcp.json`
- Create: `plugin/speaking-chunks/skills/speaking-coach/SKILL.md`
- Create: `plugin/speaking-chunks/assets/kuaikuai.png`
- Create: `scripts/validate-plugin.js`
- Test: `test/plugin-package.test.js`

**Interfaces:**
- Consumes: 现有教学 Skill、已确认块块图、Task 3 MCP 入口。
- Produces: Agent Plugins 1.0 包 `speaking-chunks`，显示名“词块开口说”，分类 `Education & Research`，短描述不超过 30 个字符。

- [ ] **Step 1: 写失败的包结构测试**：检查 JSON 语法、schema、SemVer、名称一致、短描述长度、图标存在且无敏感文件。
- [ ] **Step 2: 运行 `node --test test/plugin-package.test.js`**，确认清单尚不存在导致失败。
- [ ] **Step 3: 创建 `plugin.json`、`mcp.json` 和插件内 Skill**，把现有教学规则作为单一来源同步进去。
- [ ] **Step 4: 复制并检查块块图标**，确认是方形、至少 48×48、低于 5 MiB；如原图不适合作小图标，再单独生成裁切版。
- [ ] **Step 5: 实现并运行 `node scripts/validate-plugin.js`**，列出最终组件并拒绝密钥、数据库、`node_modules` 和无关文件。
- [ ] **Step 6: 运行 `npm test`**，预期全部通过。
- [ ] **Step 7: 提交**：`feat: package speaking chunks plugin`。

### Task 5: 本机安装验证与使用文档

**Files:**
- Modify: `README.md`
- Create: `docs/plugin-local-test.md`

**Interfaces:**
- Consumes: Task 4 的插件包和现有后端启动命令。
- Produces: 可重复的本地安装、连接、无害调用、卸载和故障排查步骤。

- [ ] **Step 1: 在支持的本地宿主中安装插件**，确认能发现 Skill 和两个工具。
- [ ] **Step 2: 启动测试后端，执行一次 `get_due_items` 和一条明确标记为测试的确认保存**。
- [ ] **Step 3: 验证保存记录可由 `/api/records` 读取，重复调用不会重复创建；清理仅使用测试数据库。
- [ ] **Step 4: 写明“本地插件不能用于手机端”以及下一阶段的阿里云远程 MCP 前置条件。
- [ ] **Step 5: 运行 `npm test` 与插件验证脚本**，记录实际通过数量。
- [ ] **Step 6: 提交**：`docs: add local plugin verification guide`。

## Self-Review

- Spec coverage：两个工具、确认门槛、Skill 内置、后端边界、隐私和本地限制均有对应任务。
- Step scan：每一步只有一个可检查结果；部署与手机测试被明确留给下一份计划。
- Type consistency：工具函数、MCP 名称、环境变量和插件名称在任务间一致。
- Review Focus：五个高风险条件分别绑定到 Task 2、3、4 的测试。
- Proportion：本计划只覆盖最小本地插件，不把部署、正式 UI 或公共发布混入同一实施批次。
