# Suvai - Razorpay TEST key setup (run once)
# Prompts for keys locally. Secret is never printed or saved to a file;
# it is stored only as a Windows user environment variable.
$ErrorActionPreference = "Stop"

Write-Host "Suvai Razorpay test-mode setup" -ForegroundColor Green
Write-Host "Get keys: Razorpay Dashboard -> Test Mode ON -> Settings -> API Keys -> Generate Test Key"
Write-Host ""

$keyId = Read-Host "Enter Razorpay Key Id (rzp_test_...)"
$keyId = $keyId.Trim()
if ($keyId -notlike "rzp_test_*") {
  Write-Host "That does not look like a TEST key id (should start rzp_test_). Stopping - use test keys only here." -ForegroundColor Red
  exit 1
}
$secure = Read-Host "Enter Razorpay Key Secret" -AsSecureString
$secret = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
  [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
if ([string]::IsNullOrWhiteSpace($secret)) { Write-Host "Secret is empty. Stopping." -ForegroundColor Red; exit 1 }

# Persist for future terminals + set for this session (child processes inherit)
[Environment]::SetEnvironmentVariable("RAZORPAY_KEY_ID", $keyId, "User")
[Environment]::SetEnvironmentVariable("RAZORPAY_KEY_SECRET", $secret, "User")
$env:RAZORPAY_KEY_ID = $keyId
$env:RAZORPAY_KEY_SECRET = $secret
$secret = $null

Write-Host "Keys saved as user environment variables (secret not shown)." -ForegroundColor Green

# Find suvai.ps1 and restart backend so payment-service picks up the keys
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
Write-Host "Verify: open http://localhost:8080/api/v1/payments/config"
Write-Host "Expected: provider=razorpay, razorpayEnabled=true, testMode=true"
Write-Host "Then checkout -> Card -> Place order -> Razorpay popup opens."
Write-Host "Test card 4111 1111 1111 1111, any future expiry/CVV. Test UPI success@razorpay"
