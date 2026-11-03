[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$ExecutablePath,
  # A copy of a real UserData folder. The sqlite file is copied by the caller with
  # its source paths already rewritten; nothing outside -SandboxRoot is written.
  [Parameter(Mandatory = $true)][string]$SandboxRoot,
  [string[]]$Steps = @('baseline', 'toggle', 'child', 'sync'),
  [string]$TogglePack = 'humanizer--blader',
  [string]$NodeExecutable = (Get-Command node.exe).Source,
  [string]$NodeModulesPath = 'C:\Users\Francis\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules'
)
# Timing of the real compiled app on a sandbox copy of a real library: one pack
# switched off and on, and "update all" against the real GitHub remotes. Stage
# timings come from reports/operation-timings.jsonl. Read-only for upstream repositories.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$appNext = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$qaRoot = [IO.Path]::GetFullPath($SandboxRoot)
$data = Join-Path $qaRoot 'data'
$profile = Join-Path $qaRoot 'profile'
$project = Join-Path $qaRoot 'project'
$runtime = Join-Path $project 'app-next\runtime'
if (-not (Test-Path -LiteralPath (Join-Path $data 'state\skillhub-next.sqlite3'))) { throw 'The sandbox has no database copy.' }
if ($qaRoot.StartsWith([IO.Path]::GetFullPath($env:LOCALAPPDATA), [StringComparison]::OrdinalIgnoreCase)) { throw 'The sandbox must not be inside LOCALAPPDATA.' }
foreach ($directory in @($profile, $runtime, (Join-Path $profile 'AppData\Local'), (Join-Path $profile 'AppData\Roaming'), (Join-Path $profile '.claude'), (Join-Path $profile '.codex'), (Join-Path $profile '.agents\skills'), (Join-Path $profile '.gemini\antigravity'))) {
  New-Item -ItemType Directory -Path $directory -Force | Out-Null
}
$exe = Join-Path $qaRoot 'AI SkillHub.exe'
Copy-Item -LiteralPath ([IO.Path]::GetFullPath($ExecutablePath)) -Destination $exe -Force
foreach ($file in @('AgentInstallDiscovery.ps1', 'SkillHub.ps1', 'Manage-AgentSkillLinks.ps1', 'Export-SkillHubDiagnostics.ps1', 'skillhub.config.example.json')) {
  Copy-Item -LiteralPath (Join-Path $appNext "runtime\$file") -Destination (Join-Path $runtime $file) -Force
}
$utf8 = [Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText((Join-Path $profile '.claude\settings.json'), '{}', $utf8)
if ($Steps -contains 'antigravity') {
  # An installed Antigravity 2.x with a skills.json of the user's. The .exe is only install evidence.
  $antigravityInstall = Join-Path $profile 'AppData\Local\Programs\Antigravity'
  $antigravityConfig = Join-Path $profile '.gemini\config'
  New-Item -ItemType Directory -Path $antigravityInstall, $antigravityConfig, (Join-Path $profile '.gemini\antigravity\skills') -Force | Out-Null
  [IO.File]::WriteAllText((Join-Path $antigravityInstall 'Antigravity.exe'), '', $utf8)
  [IO.File]::WriteAllText((Join-Path $antigravityConfig 'skills.json'), '{ "entries": [ { "path": "~/personal-skills", "exclude": ["old-.*"] } ] }', $utf8)
}
[IO.File]::WriteAllText((Join-Path $data 'skillhub.config.json'), ([ordered]@{version=3;activeSkillsFolder=(Join-Path $data 'skills');githubSourcesFolder=(Join-Path $data 'sources');autoDiscoverManualRepos=$true;manageAgentLinks=$false;preferredPathFragments=6;repositories=@()} | ConvertTo-Json -Depth 5), $utf8)

$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start(); $port = ([Net.IPEndPoint]$listener.LocalEndpoint).Port; $listener.Stop()
$environment = @{
  AI_SKILLHUB_ROOT=$project; AI_SKILLHUB_DATA_ROOT=$data; AI_SKILLHUB_QA_ROOT=$qaRoot; AI_SKILLHUB_QA_DATA_ROOT=$data;
  AI_SKILLHUB_ACTIVE_SKILLS=(Join-Path $data 'skills'); AI_SKILLHUB_SOURCES=(Join-Path $data 'sources');
  AI_SKILLHUB_CONFIG_PATH=(Join-Path $data 'skillhub.config.json'); AI_SKILLHUB_STATE=(Join-Path $data 'state'); AI_SKILLHUB_REPORTS=(Join-Path $data 'reports');
  AI_SKILLHUB_CDP_URL="http://127.0.0.1:$port"; AI_SKILLHUB_QA_STEPS=($Steps -join ','); AI_SKILLHUB_QA_TOGGLE=$TogglePack;
  USERPROFILE=$profile; HOME=$profile; APPDATA=(Join-Path $profile 'AppData\Roaming'); LOCALAPPDATA=(Join-Path $profile 'AppData\Local');
  CLAUDE_CONFIG_DIR=(Join-Path $profile '.claude'); CODEX_HOME=(Join-Path $profile '.codex'); XDG_CONFIG_HOME=(Join-Path $profile '.config');
  WEBVIEW2_USER_DATA_FOLDER=(Join-Path $qaRoot 'webview2'); WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=$port --no-proxy-server";
  NODE_PATH=$NodeModulesPath;
  # Only tools inside the sandbox profile count as installed: the real PATH would make
  # SkillHub see tools the link script (bound to the sandbox home) cannot find.
  PATH=(@((Join-Path $env:SystemRoot 'System32'), $env:SystemRoot, (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0'), (Split-Path -Parent (Get-Command git.exe).Source)) -join ';')
}
$previous = @{}
$app = $null
try {
  foreach ($key in $environment.Keys) { $previous[$key]=[Environment]::GetEnvironmentVariable($key,'Process'); [Environment]::SetEnvironmentVariable($key,$environment[$key],'Process') }
  $app = Start-Process -FilePath $exe -WindowStyle Hidden -PassThru
  $connection = $null
  for ($attempt = 0; $attempt -lt 120; $attempt++) {
    $connection = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($connection) { break }
    if ($app.HasExited) { throw 'QA app exited before CDP was ready.' }
    Start-Sleep -Milliseconds 250
  }
  if (-not $connection) { throw 'The sandbox app did not start its CDP endpoint.' }
  & $NodeExecutable (Join-Path $PSScriptRoot 'v3.3.2-speed-qa.cjs')
  if ($LASTEXITCODE -ne 0) { throw 'Speed QA failed.' }
} finally {
  if ($app -and -not $app.HasExited) {
    $actual = Get-Process -Id $app.Id -ErrorAction SilentlyContinue
    if ($actual -and [string]::Equals([IO.Path]::GetFullPath($actual.Path), $exe, [StringComparison]::OrdinalIgnoreCase)) { Stop-Process -Id $app.Id -Force }
  }
  foreach ($key in $previous.Keys) { [Environment]::SetEnvironmentVariable($key, $previous[$key], 'Process') }
}
