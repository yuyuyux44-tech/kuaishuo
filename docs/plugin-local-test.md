# “词块开口说”本地插件测试指南

这份说明验证电脑端本地插件，不代表 ChatGPT 手机端已经接通。插件显示名是“词块开口说”，内部标识是 `speaking-chunks`。

## 1. 准备与构建

在项目根目录执行：

```powershell
npm install
npm run build:plugin
node scripts/validate-plugin.js
node scripts/configure-local-plugin.js
```

`build:plugin` 会生成 `plugin/speaking-chunks/dist/index.js`。这是包含运行依赖的独立 MCP 文件；安装用户不需要在插件缓存中再次执行 `npm install`。

最后一条命令会在你的用户目录创建 `.speaking-coach/config.json`，自动生成随机令牌。令牌不会显示在终端，也不会写入项目或插件包。后端与安装后的插件都会读取这份个人配置，因此不依赖桌面应用继承某个 PowerShell 窗口的临时变量。

## 2. 启动个人后端

配置完成后直接启动：

```powershell
npm start
```

本地默认地址是 `http://127.0.0.1:8787`。

环境变量 `SPEAKING_COACH_API_URL` 和 `SPEAKING_COACH_API_TOKEN` 仍可临时覆盖个人配置，主要用于自动测试。不要在截图、Issue、提交记录或开源示例中公开 `.speaking-coach/config.json` 或真实令牌。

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
node scripts/verify-installed-plugin.js "C:\Users\你的用户名\.codex\plugins\cache\speaking-coach-local\speaking-chunks\0.2.1\dist\index.js"
```

成功时会确认：

- 暴露会话、复习、保存和修订工具；
- 能读取空的待复习队列；
- 确认后的测试词块能写入，并在下一学习会话进入复习清单；
- 相同 `requestId` 重试不会重复创建；
- `confirmed: false` 的写入会被拒绝。
- 实际复习结果可写回临时后端；确认后的旧记录修订保留历史。

## 5. 第一次人工体验

重启桌面应用并启用插件后，可以说：

> 我们开始练口语。先读取复习概况，让我选择全部或部分复习。

重点观察：

1. 是否读取真实复习概况并让你选择“全部”或“部分”；
2. 题目是否对应真实保存的记录，旧记录是否只使用已有例句；
3. 答对、提示、稍后重试和未开始的数量是否如实记录；
4. 新学表达是否先练当下说法，再换情境独立输出；
5. 保存或修订旧记录之前是否征求明确同意，成功后才报告写入。

## 6. 常见故障

- **插件能安装但工具启动失败**：先运行 `npm run build:plugin`，确认 `dist/index.js` 存在，再刷新安装。
- **后端连接失败**：确认 `npm start` 仍在运行，并重新执行一次 `node scripts/configure-local-plugin.js` 检查个人配置是否存在。
- **返回 401**：后端与插件没有读到同一份个人配置；不要为了省事关闭线上鉴权。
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
