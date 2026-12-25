[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$ProjectRoot = $PSScriptRoot
$FrontendDir = Join-Path $ProjectRoot 'frontend'
$BackendDir = Join-Path $ProjectRoot 'backend'
$VenvDir = Join-Path $BackendDir '.venv'
$BackendPython = Join-Path $VenvDir 'Scripts\python.exe'
$RequirementsFile = Join-Path $BackendDir 'requirements.txt'
$PackageLock = Join-Path $FrontendDir 'package-lock.json'
$FrontendModules = Join-Path $FrontendDir 'node_modules'
$FrontendUrl = 'http://127.0.0.1:5173/'
$BackendHealthUrl = 'http://127.0.0.1:8000/api/culture/items'

$NodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCommand -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw '未找到 npm。请先安装 Node.js 18 或更高版本，并重新打开 PowerShell。'
}
$NodeVersionText = & $NodeCommand.Source --version
if ($NodeVersionText -match '^v(?<Major>\d+)\.' -and [int]$Matches.Major -lt 18) {
    throw "当前 Node.js 版本为 $NodeVersionText；请安装 18 或更高版本。"
}
if (-not (Test-Path -LiteralPath $RequirementsFile -PathType Leaf)) {
    throw "未找到后端依赖清单：$RequirementsFile。请确认前后端目录结构完整。"
}
if (-not (Test-Path -LiteralPath $PackageLock -PathType Leaf)) {
    throw "未找到前端依赖清单：$PackageLock。请确认前后端目录结构完整。"
}

$BackendPythonCreated = $false
if (-not (Test-Path -LiteralPath $BackendPython -PathType Leaf)) {
    $PythonLauncher = Get-Command py -ErrorAction SilentlyContinue
    if ($PythonLauncher) {
        & $PythonLauncher.Source -3 -m venv $VenvDir
    }
    else {
        $PythonCommand = Get-Command python -ErrorAction SilentlyContinue
        if (-not $PythonCommand) {
            throw '未找到 Python。请先安装 Python 3.10 或更高版本，并勾选 Add Python to PATH。'
        }
        & $PythonCommand.Source -m venv $VenvDir
    }
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $BackendPython -PathType Leaf)) {
        throw '创建后端虚拟环境失败，请确认 Python 安装正常。'
    }
    $BackendPythonCreated = $true
}

$PythonVersionText = (& $BackendPython --version 2>&1 | Out-String).Trim()
if ($PythonVersionText -match 'Python (?<Major>\d+)\.(?<Minor>\d+)' -and ([int]$Matches.Major -lt 3 -or ([int]$Matches.Major -eq 3 -and [int]$Matches.Minor -lt 10))) {
    throw "当前 Python 版本为 $PythonVersionText；请安装 3.10 或更高版本。"
}

$InstallBackendDependencies = $BackendPythonCreated
if (-not $InstallBackendDependencies) {
    try {
        & $BackendPython -c 'import fastapi, uvicorn'
        $InstallBackendDependencies = $LASTEXITCODE -ne 0
    }
    catch {
        $InstallBackendDependencies = $true
    }
}
if ($InstallBackendDependencies) {
    Write-Host '正在安装后端依赖（首次运行或虚拟环境需要修复时执行）…' -ForegroundColor Cyan
    & $BackendPython -m pip install -r $RequirementsFile
    if ($LASTEXITCODE -ne 0) { throw '安装后端依赖失败，请检查网络和 pip 错误信息。' }
}

if (-not (Test-Path -LiteralPath (Join-Path $FrontendModules 'vite\bin\vite.js') -PathType Leaf)) {
    Write-Host '正在安装前端依赖（首次运行或依赖目录缺失时执行）…' -ForegroundColor Cyan
    Push-Location $FrontendDir
    try {
        & npm install
        if ($LASTEXITCODE -ne 0) { throw '安装前端依赖失败，请检查网络和 npm 错误信息。' }
    }
    finally {
        Pop-Location
    }
}

function Test-BackendReady {
    try {
        $items = Invoke-RestMethod -Uri $BackendHealthUrl -TimeoutSec 2
        return @($items).Count -gt 0
    }
    catch {
        return $false
    }
}

function Test-FrontendReady {
    try {
        $page = Invoke-WebRequest -Uri $FrontendUrl -TimeoutSec 2
        return $page.StatusCode -eq 200 -and $page.Content.Contains('<div id="root">')
    }
    catch {
        return $false
    }
}

$ShellPath = (Get-Process -Id $PID).Path
if (-not $ShellPath) {
    $ShellPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
}

if (Test-BackendReady) {
    Write-Host '后端已运行，直接复用。' -ForegroundColor Green
}
else {
    $BackendCommand = "& '$BackendPython' -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"
    Start-Process -FilePath $ShellPath -ArgumentList @('-NoExit', '-Command', $BackendCommand) -WorkingDirectory $BackendDir | Out-Null
    Write-Host '已启动后端窗口（FastAPI，端口 8000）。' -ForegroundColor Cyan
}

if (Test-FrontendReady) {
    Write-Host '前端已运行，直接复用。' -ForegroundColor Green
}
else {
    $FrontendCommand = "Set-Location -LiteralPath '$FrontendDir'; npm run dev -- --host 127.0.0.1"
    Start-Process -FilePath $ShellPath -ArgumentList @('-NoExit', '-Command', $FrontendCommand) -WorkingDirectory $FrontendDir | Out-Null
    Write-Host '已启动前端窗口（Vite，端口 5173）。' -ForegroundColor Cyan
}

$Deadline = (Get-Date).AddSeconds(30)
do {
    $BackendIsReady = Test-BackendReady
    $FrontendIsReady = Test-FrontendReady
    if ($BackendIsReady -and $FrontendIsReady) { break }
    Start-Sleep -Milliseconds 500
} while ((Get-Date) -lt $Deadline)

if (-not $BackendIsReady) { Write-Warning '后端尚未就绪；请查看后端 PowerShell 窗口中的错误信息。' }
if (-not $FrontendIsReady) { Write-Warning '前端尚未就绪；请查看前端 PowerShell 窗口中的错误信息。' }

Write-Host ''
Write-Host "前端：$FrontendUrl" -ForegroundColor Yellow
Write-Host '后端接口文档：http://127.0.0.1:8000/docs' -ForegroundColor Yellow
Write-Host '两个运行窗口可分别按 Ctrl+C 停止。'
