[CmdletBinding()]
param(
    [string]$PlasticityExe,
    [switch]$Remove
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$stockHash = '629706EDBE7A3FCA8DCDE9BE574ADE181F90605A027D957A11CBB4C7C51A80EF'
$opening = "`n<!-- PL-Mspd Favorites Reorder BEGIN -->`n<script>`n"
$closing = "`n</script>`n<!-- PL-Mspd Favorites Reorder END -->`n"
$utf8 = [System.Text.UTF8Encoding]::new($false, $true)

if (-not $PlasticityExe) {
    $PlasticityExe = Read-Host 'Paste the full path to Plasticity.exe'
}
$PlasticityExe = $PlasticityExe.Trim().Trim('"')
if (-not (Test-Path -LiteralPath $PlasticityExe -PathType Leaf) -or [IO.Path]::GetFileName($PlasticityExe) -ine 'Plasticity.exe') {
    throw 'Select the Plasticity.exe file for the installed version (for example, E:\Plasticity\app-26.1.3\Plasticity.exe).'
}
if (Get-Process -Name Plasticity -ErrorAction SilentlyContinue) {
    throw 'Save your work and close Plasticity before running this installer.'
}

$exeDirectory = (Get-Item -LiteralPath $PlasticityExe).DirectoryName
$app = Join-Path $exeDirectory 'resources/app'
$version = (Get-Content -Raw -LiteralPath (Join-Path $app 'package.json') | ConvertFrom-Json).version
if ($version -ne '26.1.3') {
    throw "This installer supports Plasticity 26.1.3. Detected version $version."
}
$entry = Join-Path $app '.webpack/renderer/app_window/index.html'
$backup = "$entry.pl-mspd-favorites.original"

$mutex = [Threading.Mutex]::new($false, 'PL-Mspd-Favorites-Renderer-Installer')
$ownsMutex = $false
try {
    try { $ownsMutex = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $ownsMutex = $true }
    if (-not $ownsMutex) { throw 'Another Favorites Reorder installer is running.' }

    $current = [IO.File]::ReadAllText($entry, $utf8)
    $hasBackup = Test-Path -LiteralPath $backup -PathType Leaf
    $originalPath = if ($hasBackup) { $backup } else { $entry }
    if ((Get-FileHash -LiteralPath $originalPath -Algorithm SHA256).Hash -ne $stockHash) {
        throw 'The original renderer does not match the official 26.1.3 package. The installer made no changes.'
    }
    $original = [IO.File]::ReadAllText($originalPath, $utf8)
    $insertAt = $original.IndexOf('</body>', [StringComparison]::Ordinal)
    $prefix = $original.Substring(0, $insertAt) + $opening
    $suffix = $closing + $original.Substring($insertAt)
    if (-not $current.Equals($original, [StringComparison]::Ordinal) -and
        -not ($current.StartsWith($prefix, [StringComparison]::Ordinal) -and $current.EndsWith($suffix, [StringComparison]::Ordinal))) {
        throw 'Another change was found in the renderer entry. The installer made no changes.'
    }

    if ($Remove) {
        $next = $original
    } else {
        $script = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'favorites-reorder.js'), $utf8)
        if ([string]::IsNullOrWhiteSpace($script) -or $script.IndexOf('</script', [StringComparison]::OrdinalIgnoreCase) -ge 0) {
            throw 'The Favorites Reorder script is invalid. Download the branch again.'
        }
        $next = $prefix + $script + $suffix
    }

    if (-not $current.Equals($next, [StringComparison]::Ordinal)) {
        $temporary = "$entry.$([Guid]::NewGuid().ToString('N')).tmp"
        try {
            [IO.File]::WriteAllText($temporary, $next, $utf8)
            $backupDestination = if ($hasBackup) { [NullString]::Value } else { $backup }
            [IO.File]::Replace($temporary, $entry, $backupDestination)
        } finally {
            if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
        }
    }

    if ($Remove) {
        Write-Host 'Removed Favorites Reorder. The original Plasticity renderer is restored.'
    } else {
        Write-Host 'Drop support is ready. Start Plasticity normally and drop Enable-Favorites-Reorder.plfavorites.json into its window.'
    }
} finally {
    if ($ownsMutex) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
