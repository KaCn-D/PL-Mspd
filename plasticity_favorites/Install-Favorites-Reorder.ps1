[CmdletBinding()]
param(
    [string]$PlasticityExe,
    [switch]$Remove
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $Remove) {
    Write-Warning 'Installation is paused after a startup failure was reported.'
    Write-Host 'If Plasticity was already modified, run Restore-Favorites-Reorder.cmd to restore the original window entry.'
    exit 1
}

$stockHash = '629706EDBE7A3FCA8DCDE9BE574ADE181F90605A027D957A11CBB4C7C51A80EF'
$opening = "`n<!-- PL-Mspd Favorites Reorder BEGIN -->`n<script>`n"
$closing = "`n</script>`n<!-- PL-Mspd Favorites Reorder END -->`n"
$utf8 = [System.Text.UTF8Encoding]::new($false, $true)

if (-not $PlasticityExe) {
    $PlasticityExe = Read-Host 'Paste the full path to Plasticity.exe'
}
$PlasticityExe = $PlasticityExe.Trim().Trim('"')
if (-not (Test-Path -LiteralPath $PlasticityExe -PathType Leaf) -or [IO.Path]::GetFileName($PlasticityExe) -ine 'Plasticity.exe') {
    throw 'Select the Plasticity.exe that was previously modified (for example, E:\Plasticity\app-26.1.3\Plasticity.exe).'
}
if (Get-Process -Name Plasticity -ErrorAction SilentlyContinue) {
    throw 'Save your work and close Plasticity before restoring the original window entry.'
}

$exeDirectory = (Get-Item -LiteralPath $PlasticityExe).DirectoryName
$app = Join-Path $exeDirectory 'resources/app'
$version = (Get-Content -Raw -LiteralPath (Join-Path $app 'package.json') | ConvertFrom-Json).version
if ($version -ne '26.1.3') {
    throw "This recovery applies to Plasticity 26.1.3. Detected version $version."
}
$entry = Join-Path $app '.webpack/renderer/app_window/index.html'
$backup = "$entry.pl-mspd-favorites.original"

function Get-BytesHash([byte[]]$Bytes) {
    $stream = [IO.MemoryStream]::new($Bytes, $false)
    try { (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash }
    finally { $stream.Dispose() }
}

$entryExists = Test-Path -LiteralPath $entry -PathType Leaf
if ($entryExists -and (Get-FileHash -LiteralPath $entry -Algorithm SHA256).Hash -eq $stockHash) {
    Write-Host 'The original Plasticity window entry is already present.'
    return
}

if ($entryExists) {
    # Reconstruct the exact stock entry, including when the backup was moved.
    $current = [IO.File]::ReadAllText($entry, $utf8)
    $start = $current.IndexOf($opening, [StringComparison]::Ordinal)
    $end = $current.LastIndexOf($closing, [StringComparison]::Ordinal)
    if ($start -lt 0 -or $end -lt $start + $opening.Length) {
        throw 'The current window entry does not contain the expected Favorites Reorder markers.'
    }
    [byte[]]$original = $utf8.GetBytes($current.Remove($start, $end + $closing.Length - $start))
} else {
    if (-not (Test-Path -LiteralPath $backup -PathType Leaf)) { throw 'The window entry and its backup are both missing.' }
    [byte[]]$original = [IO.File]::ReadAllBytes($backup)
}
if ((Get-BytesHash $original) -ne $stockHash) {
    throw 'The recovered file does not match the official 26.1.3 window entry. Use the verified original backup or repair the installation from the official package.'
}

$temporary = "$entry.$([Guid]::NewGuid().ToString('N')).tmp"
try {
    [IO.File]::WriteAllBytes($temporary, $original)
    if ($entryExists) {
        [IO.File]::Replace($temporary, $entry, [NullString]::Value)
    } else {
        [IO.File]::Move($temporary, $entry)
    }
} finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
}
Write-Host 'The original Plasticity window entry is restored. Start Plasticity normally.'
