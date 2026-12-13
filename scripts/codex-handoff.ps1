[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Task,
    [switch]$ReadOnly
)
$ErrorActionPreference = 'Stop'
if (!(Get-Command git -ErrorAction SilentlyContinue)) {
    $env:Path = "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\git\cmd;$env:Path"
}
$root = git rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0) { throw 'Start the handoff from the task checkout.' }
$branch = git branch --show-current
if (!$ReadOnly -and (!$branch -or $branch -in @('main', 'master') -or $branch -like 'release/*')) {
    throw 'Use the task branch for a handoff that can edit files.'
}

$nodeDir = Join-Path $env:ProgramFiles 'nodejs'
if (Test-Path -LiteralPath (Join-Path $nodeDir 'node.exe')) {
    $env:Path = "$nodeDir;$env:Path"
}
$codex = Join-Path $env:APPDATA 'npm/codex.cmd'
if (!(Test-Path -LiteralPath $codex)) {
    $codex = (Get-Command codex -ErrorAction Stop).Source
}

$sandbox = if ($ReadOnly) { 'read-only' } else { 'workspace-write' }
$prompt = @"
Uebernahme fuer Dado Player von Claude. Lies AGENTS.md und den zugehoerigen Eintrag in TASKS.md.
Bearbeite ausschliesslich den uebergebenen Teilauftrag im aktuellen Checkout. Pruefe vorhandene Edits vor Aenderungen.
Kein Push, keine Veroeffentlichung, kein Zugriff auf private Profile oder Schluessel.
Bei Schreibzugriff den Stand in TASKS.md festhalten. Gib gepruefte Ergebnisse und den naechsten Schritt zurueck.

Teilauftrag:
$Task
"@
# A multi-line argument is cut at the first line break by codex.cmd, so use stdin.
$OutputEncoding = New-Object System.Text.UTF8Encoding $false
# Codex logs progress to stderr, which is no failure.
$ErrorActionPreference = 'Continue'
$prompt | & $codex -c 'windows.sandbox=mxc' -c 'approval_policy=never' exec --ephemeral --sandbox $sandbox -C $root -
exit $LASTEXITCODE
