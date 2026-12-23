param(
  [string]$Web = "http://127.0.0.1:4606",
  [string]$Api = "http://127.0.0.1:4706",
  [string]$DatabaseUrl = "postgresql://freestyle_qa06:freestyle_qa06_local@127.0.0.1:55466/freestyle_qa06"
)

$ErrorActionPreference = "Continue"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $root
$tmp = Join-Path $root ".tmp"
New-Item -ItemType Directory -Force $tmp | Out-Null
$env:TEMP = $tmp
$env:TMP = $tmp
$env:DATABASE_URL = $DatabaseUrl
$env:FREESTYLE_WEB_URL = $Web
$env:FREESTYLE_API_URL = $Api
$evidenceRoot = Join-Path $root ".turbo\m06-evidence\m05"
$logRoot = Join-Path $evidenceRoot "logs"
New-Item -ItemType Directory -Force $logRoot | Out-Null
$runnerLog = Join-Path $evidenceRoot "g-runner.log"

function Run-NodeCase([string]$label, [string[]]$arguments, [string]$logName) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  & node @arguments *> (Join-Path $logRoot $logName)
  $code = $LASTEXITCODE
  $sw.Stop()
  $line = "[$(Get-Date -Format o)] $label exit=$code ms=$($sw.ElapsedMilliseconds)"
  Add-Content -Path $runnerLog -Value $line -Encoding utf8
  Write-Output $line
  return $code
}

# G03 y G04: subcasos M04 reutilizados con run-id, puertos y salida nuevos.
$subcases = @(
  @{ Case = "C07"; RunId = "m06-g3-c07-m" },
  @{ Case = "C08"; RunId = "m06-g3-c08-m" },
  @{ Case = "C12"; RunId = "m06-g3-c12-m" },
  @{ Case = "R01"; RunId = "m06-g4-r01-m" },
  @{ Case = "R03"; RunId = "m06-g4-r03-m" }
)
foreach ($sub in $subcases) {
  $ev = Join-Path $evidenceRoot $sub.RunId
  $nodeArgs = @("scripts/qa-m06/m04-contingencias.cjs", "--profile", "M", "--case", $sub.Case, "--run-id", $sub.RunId,
    "--web", $Web, "--api", $Api, "--evidence-dir", $ev)
  Run-NodeCase $sub.RunId $nodeArgs "$($sub.RunId).log" | Out-Null
}

# Metadatos depurados G03/G04.
Run-NodeCase "m05-g-evidence" @("scripts/qa-m06/m05-g-evidence.cjs") "m05-g-evidence.log" | Out-Null

# G02: ui-public requiere la API ya levantada; se inicia y detiene solo el proceso propio.
$occupied = $false
try { $r = Invoke-WebRequest -UseBasicParsing -Uri "$Api/api/health" -TimeoutSec 2; if ($r.StatusCode -eq 200) { $occupied = $true } } catch {}
if ($occupied) {
  Add-Content -Path $runnerLog -Value "[$(Get-Date -Format o)] G02 BLOQUEADO puerto API ocupado" -Encoding utf8
  Write-Output "G02_API_OCCUPIED"
} else {
  $env:DATABASE_URL = $DatabaseUrl
  $env:WS_PORT = ([uri]$Api).Port.ToString()
  $env:ALLOWED_ORIGINS = $Web
  $env:NODE_ENV = "development"
  $apiOut = Join-Path $root ".turbo\m06-evidence\g02-api.log"
  $apiErr = Join-Path $root ".turbo\m06-evidence\g02-api.err.log"
  $apiProc = Start-Process node -ArgumentList "apps/server/node_modules/tsx/dist/cli.mjs", "apps/server/src/index.ts" -WorkingDirectory $root -RedirectStandardOutput $apiOut -RedirectStandardError $apiErr -PassThru -WindowStyle Hidden
  Set-Content (Join-Path $root ".turbo\m06-evidence\g02-api.pid") $apiProc.Id
  $ready = $false
  for ($i = 0; $i -lt 120; $i++) {
    try { $r = Invoke-WebRequest -UseBasicParsing -Uri "$Api/api/ready" -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ready = $true; break } } catch {}
    Start-Sleep -Milliseconds 500
  }
  if ($ready) {
    $g2ev = Join-Path $evidenceRoot "m06-g2-ui-001"
    $g2args = @("scripts/qa-m06/m05-ui-public.cjs", "--scenario", "ui-public", "--run-id", "m06-g2-ui-001",
      "--web", $Web, "--api", $Api, "--evidence-dir", $g2ev)
    Run-NodeCase "m06-g2-ui-001" $g2args "m06-g2-ui-001.log" | Out-Null
  } else {
    Add-Content -Path $runnerLog -Value "[$(Get-Date -Format o)] G02 BLOQUEADO API no lista" -Encoding utf8
    Write-Output "G02_API_NOT_READY"
  }
  try { & taskkill /PID $apiProc.Id /T /F *> $null } catch {}
}

Write-Output "G_M05_RUNNER_DONE"
