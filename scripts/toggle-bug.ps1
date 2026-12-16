#!/usr/bin/env pwsh
<#
.SYNOPSIS
    Toggle bug flags for the testing system via POST /api/control/bugs

.DESCRIPTION
    Helper script to enable/disable injected bugs for verification testing.
    Usage: ./scripts/toggle-bug.ps1 -Bug "BUG_DOUBLE_JOIN" -Enable $true
           ./scripts/toggle-bug.ps1 -Bug "BUG_DOUBLE_JOIN" -Enable $false
           ./scripts/toggle-bug.ps1 -List
           ./scripts/toggle-bug.ps1 -Clear

.PARAMETER Bug
    The bug flag to toggle (one of: BUG_DOUBLE_JOIN, BUG_FROZEN_VIDEO_LIVE, BUG_WRONG_DRONE_TELEMETRY, BUG_DUPLICATE_MARKER_RECONNECT, BUG_HISTORY_WRONG_AUTHOR)

.PARAMETER Enable
    $true to enable, $false to disable

.PARAMETER List
    List currently active bug flags

.PARAMETER Clear
    Clear all bug flags

.PARAMETER BaseUrl
    Base URL for the API (default: http://localhost:4010)

.EXAMPLE
    ./scripts/toggle-bug.ps1 -Bug "BUG_DOUBLE_JOIN" -Enable $true
    ./scripts/toggle-bug.ps1 -List
    ./scripts/toggle-bug.ps1 -Clear
#>

param(
    [Parameter(ParameterSetName='Toggle')]
    [ValidateSet('BUG_DOUBLE_JOIN', 'BUG_FROZEN_VIDEO_LIVE', 'BUG_WRONG_DRONE_TELEMETRY', 'BUG_DUPLICATE_MARKER_RECONNECT', 'BUG_HISTORY_WRONG_AUTHOR')]
    [string]$Bug,

    [Parameter(ParameterSetName='Toggle')]
    [bool]$Enable = $true,

    [Parameter(ParameterSetName='List')]
    [switch]$List,

    [Parameter(ParameterSetName='Clear')]
    [switch]$Clear,

    [string]$BaseUrl = 'http://localhost:4010'
)

$headers = @{
    'Content-Type' = 'application/json'
}

function Get-CurrentFlags {
    try {
        $response = Invoke-RestMethod -Uri "$BaseUrl/api/control/bugs" -Method GET -Headers $headers -ErrorAction Stop
        return $response.flags
    } catch {
        Write-Error "Failed to get current flags: $($_.Exception.Message)"
        exit 1
    }
}

function Set-Flags {
    param([string[]]$Flags)
    try {
        $body = @{ flags = $Flags } | ConvertTo-Json -Compress
        $response = Invoke-RestMethod -Uri "$BaseUrl/api/control/bugs" -Method POST -Headers $headers -Body $body -ErrorAction Stop
        return $response.flags
    } catch {
        Write-Error "Failed to set flags: $($_.Exception.Message)"
        exit 1
    }
}

if ($List.IsPresent) {
    $flags = Get-CurrentFlags
    if ($flags.Count -eq 0) {
        Write-Host "No active bug flags" -ForegroundColor Yellow
    } else {
        Write-Host "Active bug flags:" -ForegroundColor Green
        $flags | ForEach-Object { Write-Host "  $_" }
    }
}
elseif ($Clear.IsPresent) {
    $result = Set-Flags @()
    Write-Host "Cleared all bug flags" -ForegroundColor Green
}
elseif ($Bug) {
    $currentFlags = Get-CurrentFlags
    if ($Enable) {
        if ($currentFlags -contains $Bug) {
            Write-Host "Bug $Bug is already enabled" -ForegroundColor Yellow
        } else {
            $newFlags = $currentFlags + $Bug
            $result = Set-Flags $newFlags
            Write-Host "Enabled $Bug" -ForegroundColor Green
            Write-Host "Active flags: $($result -join ', ')"
        }
    } else {
        if ($currentFlags -notcontains $Bug) {
            Write-Host "Bug $Bug is already disabled" -ForegroundColor Yellow
        } else {
            $newFlags = $currentFlags | Where-Object { $_ -ne $Bug }
            $result = Set-Flags $newFlags
            Write-Host "Disabled $Bug" -ForegroundColor Green
            Write-Host "Active flags: $($result -join ', ')"
        }
    }
}
else {
    Write-Host "Usage:" -ForegroundColor Cyan
    Write-Host "  ./scripts/toggle-bug.ps1 -Bug <BUG_NAME> -Enable `$true|`$false"
    Write-Host "  ./scripts/toggle-bug.ps1 -List"
    Write-Host "  ./scripts/toggle-bug.ps1 -Clear"
    Write-Host ""
    Write-Host "Available bugs:" -ForegroundColor Cyan
    Write-Host "  BUG_DOUBLE_JOIN"
    Write-Host "  BUG_FROZEN_VIDEO_LIVE"
    Write-Host "  BUG_WRONG_DRONE_TELEMETRY"
    Write-Host "  BUG_DUPLICATE_MARKER_RECONNECT"
    Write-Host "  BUG_HISTORY_WRONG_AUTHOR"
    exit 1
}