<#
.SYNOPSIS
  Pre-downloads TelegramMessenger/TinyASR speech packs (.tzf.gz) and quantized ONNX translation models
  directly into ./models/ so this folder works 100% offline on an air-gapped PC (even in a fresh browser!).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\download-offline-models.ps1
  powershell -ExecutionPolicy Bypass -File .\scripts\download-offline-models.ps1 -AsrPacks "en-ru-uk.tzf","hi-mr-ur.tzf" -TranslationRepos "Xenova/opus-mt-en-hi","Xenova/opus-mt-hi-en","Xenova/opus-mt-mul-en"
#>

param(
  [string[]]$AsrPacks = @(
    "en-ru-uk.tzf",
    "hi-mr-ur.tzf",
    "en-es-it-pt.tzf",
    "fr-de.tzf"
  ),
  [string[]]$TranslationRepos = @(
    "Xenova/opus-mt-mul-en",
    "Xenova/opus-mt-en-hi",
    "Xenova/opus-mt-hi-en",
    "Xenova/opus-mt-en-es"
  )
)

$ErrorActionPreference = "Stop"
$RootDir = Split-Path -Parent $PSScriptRoot
$ModelsDir = Join-Path $RootDir "models"
New-Item -ItemType Directory -Force -Path $ModelsDir | Out-Null

Write-Host "=== 1. Downloading TelegramMessenger/TinyASR INT4 Speech Packs ===" -ForegroundColor Cyan
foreach ($pack in $AsrPacks) {
  $gzName = if ($pack.EndsWith(".gz")) { $pack } else { "$pack.gz" }
  $dest = Join-Path $ModelsDir $gzName
  if (Test-Path $dest) {
    Write-Host "  [SKIP] Already exists: $gzName" -ForegroundColor Green
    continue
  }
  $url = "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/$gzName"
  Write-Host "  [GET] $url"
  curl.exe -fL $url -o $dest
}

Write-Host "`n=== 2. Downloading Quantized ONNX Translation Models ===" -ForegroundColor Cyan
$CommonFiles = @(
  "config.json",
  "generation_config.json",
  "tokenizer_config.json",
  "special_tokens_map.json",
  "vocab.json",
  "tokenizer.json",
  "source.spm",
  "target.spm",
  "sentencepiece.bpe.model",
  "onnx/encoder_model_quantized.onnx",
  "onnx/decoder_model_merged_quantized.onnx"
)

foreach ($repo in $TranslationRepos) {
  $repoDir = Join-Path $ModelsDir ("translation\" + ($repo -replace "/", "\"))
  $onnxDir = Join-Path $repoDir "onnx"
  New-Item -ItemType Directory -Force -Path $onnxDir | Out-Null
  Write-Host "  Repo: $repo" -ForegroundColor Yellow

  foreach ($relFile in $CommonFiles) {
    $outFile = Join-Path $repoDir ($relFile -replace "/", "\")
    if (Test-Path $outFile) { continue }
    $url = "https://huggingface.co/$repo/resolve/main/$relFile"
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    & curl.exe -fsL $url -o $outFile
    $exitCode = $LASTEXITCODE
    $ErrorActionPreference = $prevEap
    if ($exitCode -ne 0) {
      if (Test-Path $outFile) { Remove-Item -Force $outFile -ErrorAction SilentlyContinue }
    } else {
      Write-Host "    + $relFile" -ForegroundColor Green
    }
  }
}

# Update local-manifest.json (only include translation repos that have .onnx weights downloaded)
$asrFound = @(Get-ChildItem -File $ModelsDir | Where-Object { $_.Name -match "\.tzf(\.gz)?$" } | ForEach-Object { $_.Name -replace "\.gz$", "" } | Select-Object -Unique)
$transRoot = Join-Path $ModelsDir "translation"
$mtFound = @()
if (Test-Path $transRoot) {
  foreach ($org in Get-ChildItem -Directory $transRoot) {
    foreach ($r in Get-ChildItem -Directory $org.FullName) {
      $onnxCheck = Join-Path $r.FullName "onnx"
      if ((Test-Path $onnxCheck) -and @(Get-ChildItem -File $onnxCheck -Filter "*.onnx").Count -gt 0) {
        $mtFound += "$($org.Name)/$($r.Name)"
      }
    }
  }
}

$manifest = @{
  asr = $asrFound
  translation = $mtFound
} | ConvertTo-Json -Depth 4

Set-Content -Path (Join-Path $ModelsDir "local-manifest.local.json") -Value $manifest -Encoding UTF8
Write-Host "`nDone! Saved models/local-manifest.local.json. Run start-offline-pc.bat to launch 100% offline!" -ForegroundColor Cyan
