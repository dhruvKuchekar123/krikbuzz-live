#Requires -Version 7.0
param([switch]$Local, [switch]$Sample, [switch]$WriteLines)
$ErrorActionPreference = 'Stop'
if ($WriteLines -and !$Sample) { throw 'Use -Sample with -WriteLines' }
$dir = Join-Path $HOME '.krikbuzz/capacity'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$mode = if ($Local) { 'local' } else { 'gemini' }
$flags = @()
if ($Sample) { $flags += '--sample'; $mode += '-sample' }
if ($WriteLines) { $flags += '--write'; $mode += '-write' }
$env:KB_REPORT = Join-Path $dir "$mode.json"
$server = $null
try {
  if ($Local) {
    $flags += '--local'
    $exe = (Get-ChildItem "$dir/bin" -Filter llama-server.exe -Recurse | Select-Object -First 1).FullName
    if (!$exe) { throw 'Missing llama-server.exe' }
    if ((Get-FileHash "$dir/smol.gguf").Hash -ne '2e8040ceae7815abe0dcb3540b9995eaa1fa0d2ca9e797d0a635ae4433c68c2d') {
      throw 'Unexpected model checksum'
    }
    $server = Start-Process -FilePath $exe -WorkingDirectory $dir -WindowStyle Hidden -PassThru -RedirectStandardError "$dir/server.log" -RedirectStandardOutput "$dir/runtime.log" -ArgumentList '-m smol.gguf --host 127.0.0.1 --port 18764 -c 1024 -t 4 -np 1 -ngl 0'
    $ready = $false
    foreach ($i in 1..40) {
      if ($server.HasExited) { throw 'Model failed to start' }
      try {
        $ready = (Invoke-RestMethod 'http://127.0.0.1:18764/health' -TimeoutSec 2).status -eq 'ok'
      } catch { $ready = $false }
      if ($ready) { break }
      Start-Sleep -Milliseconds 500
    }
    if (!$ready -or $server.HasExited) { throw 'Local model not ready' }
  } else {
    $secret = ConvertTo-SecureString (Get-Content "$HOME/.krikbuzz/gemini.dpapi" -Raw).Trim()
    $env:KB_GEMINI = [Net.NetworkCredential]::new('', $secret).Password
    $secret.Dispose()
  }
  & node "$PSScriptRoot/capacity.mjs" @flags
  if ($LASTEXITCODE) { throw 'Benchmark failed' }
} finally {
  $env:KB_GEMINI = $null
  $env:KB_REPORT = $null
  if ($server -and !$server.HasExited) {
    $server.Refresh()
    Write-Output "Model server peak working set in bytes $($server.PeakWorkingSet64)"
    $server.Kill()
    $server.WaitForExit()
  }
}
