$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $project

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw '请先安装 Node.js 26 或更新版本，然后重新双击开始使用块说.cmd。' }
$major = [int]((node --version).TrimStart('v').Split('.')[0])
if ($major -lt 26) { throw "当前 Node.js 为 $(node --version)，需要 26 或更新版本。" }
if (-not (Get-Command codex -ErrorAction SilentlyContinue)) { throw '找不到 Codex 命令。请先安装或更新 Codex Desktop。' }

if (-not (Test-Path -LiteralPath (Join-Path $project 'node_modules'))) { npm ci; if ($LASTEXITCODE -ne 0) { throw '依赖安装失败。' } }
npm run build:plugin
if ($LASTEXITCODE -ne 0) { throw '插件构建失败。' }
node scripts/configure-local-plugin.js
if ($LASTEXITCODE -ne 0) { throw '个人配置创建失败。' }

$marketplaces = codex plugin marketplace list --json 2>$null | Out-String
if ($marketplaces -notmatch 'speaking-coach-local') {
  codex plugin marketplace add $project
  if ($LASTEXITCODE -ne 0) { throw '插件来源登记失败。' }
}
codex plugin add speaking-chunks@speaking-coach-local --json
if ($LASTEXITCODE -ne 0) { throw '插件安装失败。请关闭 Codex 和 ChatGPT Desktop 后重试。' }

$url = 'http://127.0.0.1:8787/'
try { $null = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2 }
catch {
  $out = Join-Path $project 'data\service-out.log'
  $err = Join-Path $project 'data\service-error.log'
  Start-Process -FilePath (Get-Command node).Source -ArgumentList 'src/start.js' -WorkingDirectory $project -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError $err
  Start-Sleep -Seconds 2
  $null = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 5
}
Start-Process $url
Write-Host '块说记录本已打开。首次使用请从个人配置文件中复制 apiToken 到网页。'
Write-Host "个人配置：$env:USERPROFILE\.speaking-coach\config.json"
Write-Host '重启 Codex Desktop 后，在新聊天中 @词块开口说 并发送，再开启语音。'
