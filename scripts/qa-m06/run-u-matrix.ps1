param(
  [string]$Web = "http://127.0.0.1:4606",
  [string]$Api = "http://127.0.0.1:4706",
  [string]$DatabaseUrl = "postgresql://freestyle_qa06:freestyle_qa06_local@127.0.0.1:55466/freestyle_qa06",
  [string[]]$Only = @()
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
$evidenceRoot = Join-Path $root ".turbo\m06-evidence\u"
$logRoot = Join-Path $evidenceRoot "logs"
New-Item -ItemType Directory -Force $logRoot | Out-Null
$runnerLog = Join-Path $evidenceRoot "runner.log"
$manifest = Join-Path $evidenceRoot "runner-results.jsonl"
$scriptSha = (& git hash-object scripts/qa-m06/arena-v2-u.cjs).Trim()
$productSha = (& git rev-parse HEAD).Trim()

$cases = @("U01","U02","U03","U04","U05","U06","U07","U08")
$profiles = @("D","M")
$jobs = foreach ($profile in $profiles) {
  foreach ($caseId in $cases) {
    [pscustomobject]@{ Profile = $profile; CaseId = $caseId; Id = "$caseId-$profile" }
  }
}
if ($Only.Count -gt 0) { $jobs = $jobs | Where-Object { $Only -contains $_.Id } }

foreach ($job in $jobs) {
  $slug = $job.Id.ToLowerInvariant()
  $existingPass = $null
  $nextIndex = 1
  foreach ($dir in (Get-ChildItem $evidenceRoot -Directory -ErrorAction SilentlyContinue | Where-Object Name -match "^m06-$([regex]::Escape($slug))-(\d{3})$")) {
    $summaryPath = Join-Path $dir.FullName "summary.json"
    if (-not (Test-Path $summaryPath)) { continue }
    try { $summary = Get-Content $summaryPath -Raw | ConvertFrom-Json } catch { continue }
    $idx = [int]$Matches[1]
    if ($idx -ge $nextIndex) { $nextIndex = $idx + 1 }
    if ($summary.estado -eq "PASA" -and $summary.sha -eq $productSha -and $summary.scriptSha -eq $scriptSha) { $existingPass = $summary }
  }
  if ($existingPass) {
    $line = "[$(Get-Date -Format o)] SKIP $($job.Id) PASA run=$($existingPass.runId)"
    Add-Content -Path $runnerLog -Value $line -Encoding utf8
    continue
  }
  $runId = "m06-$slug-$('{0:D3}' -f $nextIndex)"
  $ev = Join-Path $evidenceRoot $runId
  $log = Join-Path $logRoot "$runId.log"
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  & node scripts/qa-m06/arena-v2-u.cjs --profile $job.Profile --case $job.CaseId --run-id $runId --web $Web --api $Api --evidence-dir $ev *> $log
  $code = $LASTEXITCODE
  $sw.Stop()
  $estado = "SIN_SUMMARY"
  $observed = ""
  if (Test-Path (Join-Path $ev "summary.json")) {
    try {
      $summary = Get-Content (Join-Path $ev "summary.json") -Raw | ConvertFrom-Json
      $estado = [string]$summary.estado
      $observed = [string]$summary.observado
    } catch { $estado = "SUMMARY_ILEGIBLE" }
  }
  $record = [ordered]@{
    id = $job.Id; runId = $runId; exitCode = $code; estado = $estado
    duracionMs = $sw.ElapsedMilliseconds; observed = $observed
    scriptSha = $scriptSha; at = (Get-Date).ToString("o")
  } | ConvertTo-Json -Compress -Depth 4
  Add-Content -Path $manifest -Value $record -Encoding utf8
  $line = "[$(Get-Date -Format o)] $($job.Id) exit=$code estado=$estado run=$runId ms=$($sw.ElapsedMilliseconds)"
  Add-Content -Path $runnerLog -Value $line -Encoding utf8
  Write-Output $line
}

Write-Output "U_MATRIX_RUNNER_DONE"
