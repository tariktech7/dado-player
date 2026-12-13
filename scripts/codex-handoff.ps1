[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Task,
    [switch]$ReadOnly
)
$ErrorActionPreference = 'Stop'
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
& $codex -c 'windows.sandbox="mxc"' -a never exec --ephemeral --sandbox $sandbox -C $root $prompt
exit $LASTEXITCODE
