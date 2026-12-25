param(
    [string]$Server = $env:DEPLOY_HOST,
    [string]$RemoteDir = "/var/www/santral-webrtc"
)

$ErrorActionPreference = "Stop"

if (-not $Server) {
    Write-Error "Hedef sunucu belirtilmedi. Ornek: .\deploy\upload_to_server.ps1 -Server user@example.com veya DEPLOY_HOST ortam degiskeni tanimlayin."
    exit 1
}

$ProjectDir = Split-Path -Parent $PSScriptRoot

Write-Host "[1/2] Derleme ve tip kontrolu calistiriliyor..." -ForegroundColor Cyan
Push-Location $ProjectDir
npm.cmd run typecheck
npm.cmd run build
Pop-Location

Write-Host "[2/2] Proje sunucuya gonderiliyor: $Server`:$RemoteDir" -ForegroundColor Cyan
scp -r "$ProjectDir\server\dist" "$ProjectDir\client\dist" "$ProjectDir\deploy" "$Server`:$RemoteDir"

Write-Host "Yukleme tamamlandi." -ForegroundColor Green
