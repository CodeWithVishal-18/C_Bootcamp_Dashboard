<#
.SYNOPSIS
    Registers or removes a daily Windows Task Scheduler job that fetches CodeChef data every 24 hours.

.EXAMPLE
    .\scripts\setup_daily_task.ps1
    .\scripts\setup_daily_task.ps1 -Time "21:30"
    .\scripts\setup_daily_task.ps1 -Remove
#>

param(
    [string]$TaskName = "CBootcamp_CodeChef_DailySync",
    [string]$Time = "22:00",
    [switch]$Remove
)

$ErrorActionPreference = "Stop"

if ($Remove) {
    $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($existing) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "Removed scheduled task '$TaskName'."
    } else {
        Write-Host "Scheduled task '$TaskName' was not found."
    }
    exit 0
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$batPath = Join-Path $scriptDir "run_sync.bat"
$workDir = Split-Path -Parent $scriptDir

if (-not (Test-Path $batPath)) {
    throw "Could not find $batPath"
}

$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c `"$batPath`"" -WorkingDirectory $workDir
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 30)

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Description "Automatically fetches CodeChef student progress every 24 hours into data/history.json and data/history.js." `
    -Force | Out-Null

Write-Host "Scheduled task '$TaskName' registered to run daily at $Time."
Write-Host "Logs will be written to: $(Join-Path $workDir 'logs\sync.log')"
Write-Host "To run it manually right now: Start-ScheduledTask -TaskName '$TaskName'"
Write-Host "To remove it later:           .\scripts\setup_daily_task.ps1 -Remove"
