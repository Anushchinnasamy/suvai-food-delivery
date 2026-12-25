# Suvai - Gemini API key setup (run once)
# Prompts for the key locally with hidden input. The key is never printed
# or saved to a file; it is stored only as a Windows user environment
# variable (GEMINI_API_KEY), which catalog-service reads at startup.
# Without a key the AI chat still works via its local fallback.
$ErrorActionPreference = "Stop"

Write-Host "Suvai Gemini setup" -ForegroundColor Green
Write-Host "Get a key: https://aistudio.google.com/apikey -> Create API key"
Write-Host ""
Write-Host "Paste the key exactly as shown - NO quotes around it, no spaces." -ForegroundColor Yellow
Write-Host "Correct:   AIzaSy... (just the key)"
Write-Host "Wrong:     'AIzaSy...'  or  `"AIzaSy...`"  (quotes become part of the key)"
Write-Host ""

$secure = Read-Host "Enter Gemini API key (input hidden)" -AsSecureString
$key = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
  [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
if ($null -ne $key) { $key = $key.Trim() }

# Be forgiving if quotes were pasted anyway: strip one pair of them.
if ($key.Length -ge 2 -and
    (($key.StartsWith('"') -and $key.EndsWith('"')) -or
     ($key.StartsWith("'") -and $key.EndsWith("'")))) {
  Write-Host "Removed surrounding quotes from the pasted key." -ForegroundColor Yellow
  $key = $key.Substring(1, $key.Length - 2).Trim()
}
if ([string]::IsNullOrWhiteSpace($key)) {
  Write-Host "Key is empty. Stopping - nothing saved." -ForegroundColor Red
  exit 1
}
if ($key -match '\s') {
  Write-Host "That key contains spaces, so it was probably pasted incorrectly. Stopping." -ForegroundColor Red
  exit 1
}

$model = Read-Host "Gemini model [gemini-2.0-flash]"
if ([string]::IsNullOrWhiteSpace($model)) { $model = "gemini-2.0-flash" }
$model = $model.Trim().Trim('"').Trim("'")
if ($model -notmatch '^[A-Za-z0-9._-]+$') {
  Write-Host "Model name looks invalid (letters, digits, dot, dash, underscore only; no quotes). Stopping." -ForegroundColor Red
  exit 1
}

# Persist for future terminals + set for this session (child processes inherit)
[Environment]::SetEnvironmentVariable("GEMINI_API_KEY", $key, "User")
[Environment]::SetEnvironmentVariable("GEMINI_MODEL", $model, "User")
$env:GEMINI_API_KEY = $key
$env:GEMINI_MODEL = $model
$key = $null

Write-Host "Saved GEMINI_API_KEY (hidden) and GEMINI_MODEL=$model as user environment variables." -ForegroundColor Green

# Find suvai.ps1 and restart backend so catalog-service picks up the key
$candidates = @(
  (Join-Path $PSScriptRoot "suvai.ps1"),
  (Join-Path $HOME "suvai.ps1"),
  (Join-Path $HOME "suvai-microservices 3\suvai.ps1")
)
$suvai = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($suvai) {
  Write-Host "Restarting Suvai via $suvai ..."
  & $suvai stop
  & $suvai start
} else {
  Write-Host "suvai.ps1 not found next to this script. Restart manually:" -ForegroundColor Yellow
  Write-Host "  .\suvai.ps1 stop"
  Write-Host "  .\suvai.ps1 start"
  Write-Host "(Open a NEW PowerShell window first so the new env vars are loaded.)"
}

Write-Host ""
Write-Host "Verify (PowerShell):"
Write-Host '  Invoke-RestMethod -Method Post -Uri http://localhost:8080/api/v1/catalog/ai/chat -ContentType "application/json" -Body ''{"message":"veg dosa under 150 in Adyar"}'''
Write-Host "Expected: data.provider = gemini (local-fallback means the key was not picked up;"
Write-Host "restart the backend from a new PowerShell window and try again)."
