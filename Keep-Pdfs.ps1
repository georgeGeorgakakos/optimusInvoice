<#
  Keep-Pdfs.ps1 - invoice PDFs survive a rebuild of the app container

  The app stores PDFs in /app/data/uploads, but the compose files mounted the volume
  at /app/uploads. So every rebuild deleted the PDFs.

    .\Keep-Pdfs.ps1             BEFORE the rebuild: copies the PDFs out of the running
                                container and corrects the two lines in the compose files
    .\Keep-Pdfs.ps1 -Restore    AFTER the rebuild: copies the PDFs back

  Running it twice does no harm. The copy stays in .\uploads-backup until you delete it.
#>
param([switch]$Restore, [string]$Container = "optimus-app")
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$backup = Join-Path $PSScriptRoot "uploads-backup"

function Test-Running {
    $names = docker ps --format "{{.Names}}"
    if ($LASTEXITCODE -ne 0) { throw "Docker does not answer. Start Docker Desktop and try again." }
    return ($names -contains $Container)
}

if ($Restore) {
    if (-not (Test-Path $backup)) { throw "There is no uploads-backup folder. Nothing to restore." }
    if (-not (Test-Running)) { throw "The container $Container is not running. Start it first." }
    docker cp "$backup/." "${Container}:/app/data/uploads"
    if ($LASTEXITCODE -ne 0) { throw "The copy failed. The PDFs are still in uploads-backup." }
    Write-Host "PDFs restored." -ForegroundColor Green
    return
}

if (-not (Test-Running)) { throw "The container $Container is not running, so its PDFs cannot be saved. Start it first." }
New-Item -ItemType Directory -Force $backup | Out-Null
docker exec $Container test -d /app/data/uploads
if ($LASTEXITCODE -eq 0) {
    docker cp "${Container}:/app/data/uploads/." $backup
    if ($LASTEXITCODE -ne 0) { throw "The copy failed. The compose files were not changed. Do not rebuild yet." }
    $count = @(Get-ChildItem $backup -Recurse -File).Count
    Write-Host "$count files saved in uploads-backup." -ForegroundColor Green
}
else { Write-Host "The container has no PDFs yet." }

$utf8 = New-Object System.Text.UTF8Encoding($false)
foreach ($name in "docker-compose.yml", "docker-compose.prod.yml", "docker-compose.GPU.yml") {
    $file = Join-Path $PSScriptRoot $name
    if (-not (Test-Path $file)) { continue }
    $old = [System.IO.File]::ReadAllText($file, $utf8)
    $new = $old -replace '(?m)^(\s*-\s*)uploads:/app/uploads(?=\s|$)', '${1}uploads-data:/app/data/uploads'
    if ($new -eq $old) { Write-Host "$name is already right."; continue }
    $new = $new -replace '(?m)^  uploads:(?=\s|$)', '  uploads-data:'
    [System.IO.File]::WriteAllText($file, $new, $utf8)
    Write-Host "$name corrected." -ForegroundColor Green
}
Write-Host "Now rebuild the app, then run: .\Keep-Pdfs.ps1 -Restore"
