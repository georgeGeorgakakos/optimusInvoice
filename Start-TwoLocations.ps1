<#
  Starts two OptimusInvoice locations on this computer:
    Location 1  http://localhost:3000   (your existing data)
    Location 2  http://localhost:3001   (empty)

  Run it from the project folder:   .\Start-TwoLocations.ps1
  Stop location 2 again with:       .\Start-TwoLocations.ps1 -StopSecond

  It adds COMPOSE_FILE to .env, so deployDockerFull.ps1 keeps the location
  settings. PDFs inside the current app container are copied out before the
  container is replaced, and put back afterwards.
#>
param([switch]$StopSecond)

$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot

function Stop-WithError($text) { Write-Host "ERROR: $text" -ForegroundColor Red; exit 1 }
function Write-Step($text) { Write-Host ">> $text" -ForegroundColor Cyan }

if (-not (Test-Path ".env")) { Stop-WithError ".env not found. Run deployDockerFull.ps1 once first." }

# Explicit files, so this script works whether or not COMPOSE_FILE is already set.
$files = @("-f", "docker-compose.yml", "-f", "docker-compose.locations.yml")

if ($StopSecond) {
    docker compose @files stop app-2 optimusdb-2
    if ($LASTEXITCODE -ne 0) { Stop-WithError "Location 2 could not be stopped." }
    Write-Host "Location 2 is stopped. Its data is kept."
    exit 0
}

$envPath = Join-Path $PSScriptRoot ".env"
try { $envText = [System.IO.File]::ReadAllText($envPath) } catch { Stop-WithError "The .env file could not be read. $($_.Exception.Message)" }
if ($envText -match '(?m)^\s*DB_BACKEND\s*=\s*"?mysql') {
    Stop-WithError "DB_BACKEND is mysql in .env. Two locations need DB_BACKEND=optimusdb."
}
if ($envText -match '(?m)^\s*OPTIMUSDB_URL\s*=') {
    Stop-WithError "OPTIMUSDB_URL is set in .env. Comment it out, so that location 1 uses its own node."
}

# Keep the PDFs of the current container (only the first time).
$backup = $null
$mounts = docker inspect optimus-app --format "{{range .Mounts}}{{.Destination}} {{end}}" 2>$null
if ($LASTEXITCODE -eq 0 -and "$mounts" -notmatch "/app/data/uploads") {
    $folder = Join-Path $PSScriptRoot ("uploads-backup-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
    New-Item -ItemType Directory $folder | Out-Null
    Write-Step "Copying the PDFs out of the current container ..."
    $message = docker cp "optimus-app:/app/data/uploads/." $folder 2>&1
    if ($LASTEXITCODE -eq 0) {
        $backup = $folder
        Write-Host "   $((Get-ChildItem $folder -Recurse -File).Count) files in $folder"
    } elseif ("$message" -match "Could not find the file|No such") {
        Write-Host "   No PDFs in the container."
        Remove-Item $folder
    } else {
        Stop-WithError "The PDFs could not be copied, so nothing was changed. $message"
    }
}

if ($envText -notmatch '(?m)^\s*COMPOSE_FILE\s*=') {
    Write-Step "Adding COMPOSE_FILE to .env ..."
    if ($envText.Length -gt 0 -and -not $envText.EndsWith("`n")) { $envText += "`r`n" }
    $envText += "COMPOSE_PATH_SEPARATOR=;`r`nCOMPOSE_FILE=docker-compose.yml;docker-compose.locations.yml`r`n"
    [System.IO.File]::WriteAllText($envPath, $envText, (New-Object System.Text.UTF8Encoding($false)))
} elseif ($envText -notmatch '(?m)^\s*COMPOSE_FILE\s*=.*docker-compose\.locations\.yml') {
    Write-Host "NOTE: .env has its own COMPOSE_FILE. Add docker-compose.locations.yml to it, or later deployments switch sharing off." -ForegroundColor Yellow
}

$env:COMPOSE_PROFILES = "optimusdb"
Write-Step "Building the app and starting both locations (a node can take 2 minutes) ..."
docker compose @files build app
if ($LASTEXITCODE -ne 0) { Stop-WithError "The app image could not be built. Nothing was restarted." }
docker compose @files up -d --no-build optimusdb optimusdb-2 vlm app app-2
$started = $LASTEXITCODE -eq 0

if ($backup) {
    Write-Step "Putting the PDFs back ..."
    docker cp "$backup/." "optimus-app:/app/data/uploads"
    if ($LASTEXITCODE -ne 0) { Stop-WithError "The PDFs could not be put back. They are safe in $backup" }
    Write-Host "   Done. You can delete $backup once you have opened an old invoice."
}
if (-not $started) { Stop-WithError "Not everything started. Check:  docker compose ps   and   docker logs optimusdb-2 --tail 50" }

Write-Host ""
Write-Host "Location 1:  http://localhost:3000/locations" -ForegroundColor Green
Write-Host "Location 2:  http://localhost:3001/locations" -ForegroundColor Green
Write-Host "Next:        .\Test-TwoLocations.ps1"
