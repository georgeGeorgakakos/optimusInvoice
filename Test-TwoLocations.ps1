<#
  Checks that two real OptimusDB nodes copy documents to each other.
  Writes one small test document on each node (store oi_sync_check) and waits
  for it on the other. It does not touch invoices.

    .\Test-TwoLocations.ps1
#>
param(
    [string]$NodeA = "http://localhost:8089",
    [string]$NodeB = "http://localhost:8090",
    [string]$Context = "swarmkb",
    [int]$WaitSeconds = 90
)
$ErrorActionPreference = "Stop"
$store = "oi_sync_check"
$failed = 0

function Send-Command($node, $cmd, $criteria) {
    $body = @{ method = @{ cmd = $cmd; argcnt = 1 }; dstype = $store; criteria = @($criteria) } | ConvertTo-Json -Depth 6
    $data = (Invoke-RestMethod "$node/$Context/command" -Method Post -Body $body -ContentType "application/json" -TimeoutSec 30).data
    if ($data -is [string] -and $data.StartsWith("ERROR")) { throw $data }
    $data
}
function Show-Result($ok, $text) {
    if ($ok) { Write-Host "[ OK ] $text" -ForegroundColor Green }
    else { Write-Host "[FAIL] $text" -ForegroundColor Red; $script:failed++ }
}

try {
    $a = Invoke-RestMethod "$NodeA/$Context/agent/status" -TimeoutSec 30
    $b = Invoke-RestMethod "$NodeB/$Context/agent/status" -TimeoutSec 30
} catch {
    Show-Result $false "A node does not answer: $($_.Exception.Message)"
    exit 1
}
Show-Result ($a.agent.peer_id -ne $b.agent.peer_id) "The nodes have different identities"
Show-Result (@($a.peers | Where-Object { $_.peer_id -eq $b.agent.peer_id }).Count -gt 0) "The nodes are connected to each other"

# Open the store on both nodes first. A node only receives stores it has open.
Send-Command $NodeA "crudget" @{ _id = "none" } | Out-Null
Send-Command $NodeB "crudget" @{ _id = "none" } | Out-Null

foreach ($way in @(@("A", $NodeA, "B", $NodeB), @("B", $NodeB, "A", $NodeA))) {
    $id = "check-$($way[0])-" + [guid]::NewGuid().ToString("N")
    Send-Command $way[1] "crudput" @{ _id = $id; note = "OptimusInvoice sync check" } | Out-Null
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $arrived = $false
    while (-not $arrived -and $clock.Elapsed.TotalSeconds -lt $WaitSeconds) {
        $arrived = @(Send-Command $way[3] "crudget" @{ _id = $id } | Where-Object { $_._id -eq $id }).Count -gt 0
        if (-not $arrived) { Start-Sleep -Milliseconds 500 }
    }
    $seconds = [math]::Round($clock.Elapsed.TotalSeconds, 1)
    if ($arrived) { Show-Result $true "Node $($way[0]) -> node $($way[2]): arrived after $seconds s" }
    else { Show-Result $false "Node $($way[0]) -> node $($way[2]): did not arrive within $WaitSeconds s" }
}

if ($failed) {
    Write-Host "`nSharing does not work yet. Useful logs:  docker logs optimusdb-2 --tail 100" -ForegroundColor Yellow
    exit 1
}
Write-Host "`nBoth nodes share documents."
