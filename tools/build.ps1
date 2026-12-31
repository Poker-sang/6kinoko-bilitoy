param(
    [ValidateSet('web','dev','compact','hq')][string]$Channel='web',
    [string]$Bundle='',
    [int]$Jobs=6,
    [switch]$Offline
)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath "$PSScriptRoot/.."
$flags=@('-DCMAKE_BUILD_TYPE=Release',"-DK6_CHANNEL=$Channel")
if ($Channel -eq 'dev') { $flags+='-DK6_DEBUG=ON' } else { $flags+='-DK6_DEBUG=OFF' }
if (!$Bundle) { $Bundle='assets/6kinoko.bin' }
$flags+="-DK6_PACK=$((Resolve-Path -LiteralPath $Bundle).Path.Replace('\','/'))"
emcmake cmake -G Ninja -S . -B "build-runs/$Channel" @flags
if($LASTEXITCODE) {throw 'CMake configuration failed'}
cmake --build "build-runs/$Channel" --parallel $Jobs
if($LASTEXITCODE) {throw 'Build failed'}
# CMake's POST_BUILD copy only runs on a relink. Keep script-only and style
# changes in an incremental build in sync with a clean checkout as well.
$runtime=Join-Path $PWD "runtime-builds/$Channel"
foreach($source in (Get-ChildItem -LiteralPath 'web' -File)){
    Copy-Item -LiteralPath $source.FullName -Destination (Join-Path $runtime $source.Name)
}
$params=@($Channel)
if($Offline){$params+='--offline'}
python -B tools/package.py @params
if($LASTEXITCODE) {throw 'Packaging failed'}
