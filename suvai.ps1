# Suvai control - one script for start / stop / status / restart
# Usage:  .\suvai.ps1 start   |   .\suvai.ps1 status   |   .\suvai.ps1 stop   |   .\suvai.ps1 restart
param([string]$Action = "status")

$Project  = "$HOME\suvai-microservices 3"
$Backend  = "$Project\backend"
$Frontend = "$Project\frontend"
$PgCtl    = "$HOME\tools\postgres\pgsql\bin\pg_ctl.exe"
$PgData   = "$HOME\tools\pgdata"
$NodeDir  = "$HOME\tools\node-v22.14.0-win-x64"
if (Test-Path $NodeDir) { $env:Path = "$NodeDir;$env:Path" }
if (-not $env:DB_PASSWORD) { $env:DB_PASSWORD = "postgres" }

$Services = @(
  @{ Name = "api-gateway";          Port = 8080 },
  @{ Name = "auth-service";         Port = 8081 },
  @{ Name = "catalog-service";      Port = 8082 },
  @{ Name = "cart-service";         Port = 8083 },
  @{ Name = "order-service";        Port = 8084 },
  @{ Name = "payment-service";      Port = 8085 },
  @{ Name = "tracking-service";     Port = 8086 },
  @{ Name = "notification-service"; Port = 8087 },
  @{ Name = "profile-service";      Port = 8088 }
)

function Test-Port([int]$Port) {
  return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

function Show-Status {
  Write-Host "`nSuvai status" -ForegroundColor Cyan
  $pg = if (Test-Port 5432) { "UP" } else { "DOWN" }
  Write-Host ("  {0,-24} port 5432  {1}" -f "postgresql", $pg)
  foreach ($s in $Services) {
    $state = "DOWN"
    if (Test-Port $s.Port) {
      $state = "UP (port open)"
      try {
        $r = Invoke-RestMethod "http://localhost:$($s.Port)/actuator/health" -TimeoutSec 3
        if ($r.status) { $state = $r.status }
      } catch { }
    }
    Write-Host ("  {0,-24} port {1}  {2}" -f $s.Name, $s.Port, $state)
  }
  $fe = if (Test-Port 5173) { "UP  -> http://localhost:5173" } else { "DOWN" }
  Write-Host ("  {0,-24} port 5173  {1}`n" -f "frontend", $fe)
}

function Start-Postgres {
  if (Test-Port 5432) { Write-Host "PostgreSQL already running."; return }
  Write-Host "Starting PostgreSQL..."
  & $PgCtl -D $PgData -l "$PgData\postgres.log" start
  Start-Sleep -Seconds 3
}

function Start-Backend {
  foreach ($s in $Services) {
    if (Test-Port $s.Port) {
      Write-Host "$($s.Name) already running on $($s.Port) - skipping (no port conflict)."
      continue
    }
    $jar = Get-ChildItem "$Backend\$($s.Name)\target\*.jar" -ErrorAction SilentlyContinue |
           Where-Object { $_.Name -notlike "*.original" } | Select-Object -First 1
    if (-not $jar) { Write-Host "No jar found for $($s.Name) - build first." -ForegroundColor Yellow; continue }
    Write-Host "Starting $($s.Name)..."
    Start-Process powershell -ArgumentList "-NoExit","-Command",
      "`$Host.UI.RawUI.WindowTitle='$($s.Name)'; `$env:DB_PASSWORD='$env:DB_PASSWORD'; java -jar '$($jar.FullName)'"
    Start-Sleep -Seconds 3
  }
}

function Start-Frontend {
  if (Test-Port 5173) { Write-Host "Frontend already running -> http://localhost:5173"; return }
  Write-Host "Starting frontend..."
  Start-Process powershell -ArgumentList "-NoExit","-Command",
    "`$Host.UI.RawUI.WindowTitle='suvai-frontend'; `$env:Path='$NodeDir;' + `$env:Path; Set-Location '$Frontend'; npm run dev"
}

function Stop-App {
  $ports = @($Services | ForEach-Object { $_.Port }) + 5173
  foreach ($port in $ports) {
    Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
        $proc = Get-Process -Id $_ -ErrorAction SilentlyContinue
        if ($proc -and $proc.ProcessName -in @("java","node")) {
          Write-Host "Stopping $($proc.ProcessName) on port $port (PID $_)..."
          Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue
        }
      }
  }
  Start-Sleep -Seconds 2
}

switch ($Action.ToLower()) {
  "start" {
    Start-Postgres
    Start-Backend
    Start-Frontend
    Write-Host "`nWaiting 30 seconds for services, then checking status..."
    Start-Sleep -Seconds 30
    Show-Status
    Write-Host "Open http://localhost:5173"
  }
  "stop" {
    Stop-App
    Write-Host "Suvai app stopped. PostgreSQL left running (use stop-all to stop it too)."
    Show-Status
  }
  "stop-all" {
    Stop-App
    & $PgCtl -D $PgData stop
    Show-Status
  }
  "restart" {
    Stop-App
    Start-Postgres
    Start-Backend
    Start-Frontend
    Start-Sleep -Seconds 30
    Show-Status
  }
  default { Show-Status }
}
