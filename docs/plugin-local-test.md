# “词块开口说”本地插件测试指南

这份说明验证电脑端本地插件，不代表 ChatGPT 手机端已经接通。插件显示名是“词块开口说”，内部标识是 `speaking-chunks`。

## 1. 准备与构建

在项目根目录执行：

```powershell
npm install
npm run build:plugin
node scripts/validate-plugin.js
```

`build:plugin` 会生成 `plugin/speaking-chunks/dist/index.js`。这是包含运行依赖的独立 MCP 文件；安装用户不需要在插件缓存中再次执行 `npm install`。

## 2. 启动个人后端

为个人后端设置一个随机长令牌，不要把真实令牌写进代码或 Git：

```powershell
$env:SPEAKING_COACH_API_TOKEN = "仅供你自己保存的随机长令牌"
npm start
```

本地默认地址是 `http://127.0.0.1:8787`。本地插件进程需要取得同样的两个环境变量：

```text
SPEAKING_COACH_API_URL=http://127.0.0.1:8787
SPEAKING_COACH_API_TOKEN=与后端相同的令牌
```

不要在截图、Issue、提交记录或开源示例中公开真实令牌。

## 3. 登记并安装本地插件

项目已提供 `.agents/plugins/marketplace.json`，它把插件目录作为本地来源。首次使用时执行：

```powershell
codex plugin marketplace add "项目根目录"
codex plugin add speaking-chunks@speaking-coach-local --json
```

修改插件后，先重新运行 `npm run build:plugin`，再重复 `codex plugin add ...` 刷新安装副本。随后重启 ChatGPT/Codex 桌面应用，让新会话重新发现插件和 Skill。

卸载测试副本时使用：

```powershell
codex plugin remove speaking-chunks@speaking-coach-local
```

移除插件不会删除项目源代码；真实学习数据库仍由后端单独管理。

## 4. 无真实数据的闭环检查

以下命令会创建临时数据库，通过已安装的插件副本完成一次读取和确认保存，然后自动删除全部测试数据：

```powershell
node scripts/verify-installed-plugin.js "C:\Users\你的用户名\.codex\plugins\cache\speaking-coach-local\speaking-chunks\0.1.0\dist\index.js"
```

成功时会确认：

- 只暴露 `get_due_items` 和 `save_expression`；
- 能读取空的待复习队列；
- 确认后的测试词块能写入；
- 相同 `requestId` 重试不会重复创建；
- `confirmed: false` 的写入会被拒绝。

## 5. 第一次人工体验

重启桌面应用并启用插件后，可以说：

> 我们开始练口语。先看看今天有没有需要复习的内容，然后聊聊我今天喝了什么。

重点观察：

1. 没有待复习记录时，是否如实说明，而不是编造记录；
2. 你不会说“一杯咖啡”时，是否教 `a cup of coffee`；
3. 是否先让你立即复现或造句；
4. 保存前是否明确询问你；
5. 只有你同意后，是否才报告保存成功。

## 6. 常见故障

- **插件能安装但工具启动失败**：先运行 `npm run build:plugin`，确认 `dist/index.js` 存在，再刷新安装。
- **后端连接失败**：确认 `npm start` 仍在运行，地址正确，插件与后端使用同一个令牌。
- **返回 401**：令牌缺失或不一致；不要为了省事关闭线上鉴权。
- **保存失败**：插件必须明确说明失败，不能假装已经记录。先看后端终端错误，再重试同一个 `requestId`。
- **当前会话看不到新插件**：重启桌面应用并新建会话；安装不会让已经运行的会话自动重新加载能力。

## 7. 手机端下一阶段

本地 `stdio` 插件只能在有本地进程的电脑端运行。要让 ChatGPT 手机端使用同一学习记录，需要另做远程部署：

1. 把数据 API 和远程 MCP 部署到个人阿里云服务器；
2. 用已有域名配置 HTTPS；
3. 加入个人身份验证、请求限流、日志脱敏和数据库备份；
4. 在手机端支持的插件环境中连接远程 MCP；
5. 用真实 Live 会话验证语音模式是否会调用工具。

在以上步骤完成前，不应宣称手机 Live 已能自动收录或长期记忆。
