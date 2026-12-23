param(
    [ValidateSet('Debug', 'Release')][string]$Configuration = 'Release',
    [string]$KeyFile,
    [string]$Certificate,
    [string]$OutputDirectory,
    [switch]$Offline,
    [switch]$UiLicenseFixture,
    [switch]$Unsigned,
    [switch]$AmazonStore
)

$ErrorActionPreference = 'Stop'
if ($UiLicenseFixture -and ($Configuration -ne 'Debug' -or -not $env:DADO_LICENSE_TEST_CONFIG)) {
    throw 'UI license fixtures require a debug build and an explicit test configuration.'
}
if ($Unsigned -and $Configuration -ne 'Release') {
    throw 'Unsigned output is only supported for Release builds.'
}
$root = Split-Path -Parent $PSScriptRoot
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = $env:ANDROID_SDK_ROOT }
if ($IsWindows -or $env:OS -eq 'Windows_NT') {
    $toolchain = Join-Path $env:LOCALAPPDATA 'Temp/android-build'
    if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $toolchain 'sdkroot' }
    if (-not $env:JAVA_HOME) { $env:JAVA_HOME = Join-Path $toolchain 'jdk/jdk-17.0.21+9' }
    $npm = 'npm.cmd'
    $wrapper = './gradlew.bat'
    $signer = 'apksigner.bat'
    $exe = '.exe'
} else {
    $npm = 'npm'
    $wrapper = './gradlew'
    $signer = 'apksigner'
    $exe = ''
}
if (-not $env:ANDROID_HOME -or -not (Test-Path -LiteralPath $env:ANDROID_HOME)) {
    throw 'Set ANDROID_HOME to the Android SDK.'
}
$tools = Join-Path $env:ANDROID_HOME 'build-tools/34.0.0'
$client = Join-Path $root 'SmartTV/client'
$androidBuild = Join-Path $PSScriptRoot 'google-tv/build/outputs/apk'
$packageName = 'google-tv'
$deliveryName = 'Dado-Player-Google-TV.apk'
$archiveChannel = 'Google-TV'
$gradleVariant = $Configuration
if ($AmazonStore) {
    $appstoreKey = Join-Path $PSScriptRoot 'google-tv/src/amazon/assets/AppstoreAuthenticationKey.pem'
    if (-not (Test-Path -LiteralPath $appstoreKey -PathType Leaf) -or (Get-Item -LiteralPath $appstoreKey).Length -eq 0) {
        throw 'Missing android/google-tv/src/amazon/assets/AppstoreAuthenticationKey.pem. Download the app public key from Amazon Developer Console.'
    }
    $androidBuild = Join-Path $androidBuild 'amazon'
    $packageName = 'google-tv-amazon'
    $deliveryName = 'Dado-Player-Fire-TV.apk'
    $archiveChannel = 'Fire-TV'
    $gradleVariant = "Amazon$Configuration"
}
$release = Get-Content -LiteralPath (Join-Path $root 'release.json') -Raw | ConvertFrom-Json
$version = $release.version
if ($release.revision) { $version += ".$($release.revision)" }

& python (Join-Path $root 'scripts/release_version.py') --check
if ($LASTEXITCODE -ne 0) { throw 'Version metadata differs.' }
Push-Location $client
$savedProfile = $env:DADO_TIZEN_PROFILE
$savedAmazon = $env:DADO_AMAZON_STORE
try {
    $env:DADO_TIZEN_PROFILE = 'modern'
    $env:DADO_AMAZON_STORE = if ($AmazonStore) { 'true' } else { 'false' }
    $npmArgs = @('ci', '--no-audit', '--no-fund')
    if ($Offline) { $npmArgs += '--offline' }
    & $npm @npmArgs
    if ($LASTEXITCODE -ne 0) { throw 'TV client dependencies could not be installed.' }
    & $npm run build
    if ($LASTEXITCODE -ne 0) { throw 'TV client build failed.' }
} finally {
    $env:DADO_TIZEN_PROFILE = $savedProfile
    $env:DADO_AMAZON_STORE = $savedAmazon
    Pop-Location
}
Push-Location $PSScriptRoot
try {
    $gradleArgs = @(":google-tv:assemble$gradleVariant", '--no-daemon')
    if ($AmazonStore) { $gradleArgs += '-PdadoAmazonStore=true' }
    if ($UiLicenseFixture) { $gradleArgs += '-PdadoUiLicenseFixture' }
    if ($Offline) { $gradleArgs += '--offline' }
    if ($exe) { & $wrapper @gradleArgs }
    else { & bash $wrapper @gradleArgs }
    if ($LASTEXITCODE -ne 0) { throw 'Google TV APK build failed.' }
} finally {
    Pop-Location
}
if ($Configuration -eq 'Debug') {
    Write-Output (Join-Path $androidBuild "debug/$packageName-debug.apk")
    return
}

$apk = Join-Path $androidBuild "release/$packageName-release-unsigned.apk"
if (-not (Test-Path -LiteralPath $apk)) { throw 'Unsigned Google TV APK is missing.' }
if ($Unsigned) {
    Write-Output $apk
    return
}

if (-not $KeyFile) { $KeyFile = Join-Path $PSScriptRoot 'app/dadoplayer-release.pk8.der' }
if (-not $Certificate) { $Certificate = Join-Path $PSScriptRoot 'app/dadoplayer-release.x509.pem' }
$signed = Join-Path $androidBuild "release/$deliveryName"
& (Join-Path $tools $signer) sign --key $KeyFile --cert $Certificate --out $signed $apk
if ($LASTEXITCODE -ne 0) { throw 'Google TV APK signing failed.' }
& (Join-Path $tools $signer) verify --verbose $signed
if ($LASTEXITCODE -ne 0) { throw 'Google TV APK signature could not be verified.' }
& (Join-Path $tools "zipalign$exe") -c 4 $signed
if ($LASTEXITCODE -ne 0) { throw 'Google TV APK ZIP alignment differs.' }
$manifest = (& (Join-Path $tools "aapt$exe") dump badging $signed) -join "`n"
$expected = "package: name='com.tarik.dadoplayer.tv' versionCode='$($release.androidBuild)' versionName='$version'"
if ($LASTEXITCODE -ne 0 -or -not $manifest.Contains($expected) -or
    $manifest.Contains('application-debuggable') -or -not $manifest.Contains("android.software.leanback")) {
    throw 'Google TV APK identity, version or TV manifest differs.'
}
$releases = if ($OutputDirectory) { $OutputDirectory } else { Join-Path $root 'Releases' }
[void](New-Item -ItemType Directory -Path $releases -Force)
$delivery = Join-Path $releases $deliveryName
if ((Test-Path -LiteralPath $delivery) -and
    (Get-FileHash -LiteralPath $signed).Hash -ne (Get-FileHash -LiteralPath $delivery).Hash) {
    $old = (& (Join-Path $tools "aapt$exe") dump badging $delivery) -join "`n"
    if ($old -notmatch "name='com\.tarik\.dadoplayer\.tv' versionCode='(\d+)' versionName='([\d.]+)'") {
        throw 'Existing Google TV APK has an unknown identity.'
    }
    $archive = Join-Path $releases "Archiv/$archiveChannel/$($Matches[2])-Build-$($Matches[1])"
    [void](New-Item -ItemType Directory -Path $archive -Force)
    $backup = Join-Path $archive $deliveryName
    if (Test-Path -LiteralPath $backup) {
        if ((Get-FileHash -LiteralPath $backup).Hash -ne (Get-FileHash -LiteralPath $delivery).Hash) {
            throw 'The existing Google TV archive copy differs.'
        }
    } else {
        Copy-Item -LiteralPath $delivery -Destination $backup
    }
}
Copy-Item -LiteralPath $signed -Destination $delivery -Force
Write-Output $delivery
