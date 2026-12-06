# scripts/game_schedule.ps1
# game-generate-pool : 매일 오후 11:30 KST (14:30 UTC) — 당일 거래일 풀 생성 (= 9:30 AM EST / 10:30 AM EDT)
# game-resolve       : 매일 오전 06:00 KST (21:00 UTC 전날) — 전날 판정 (장 마감 후)
param([ValidateSet("pool","resolve")] [string]$Action)

$dotenv = Join-Path $PSScriptRoot "..\\.env"
if (Test-Path $dotenv) {
    Get-Content $dotenv | ForEach-Object {
        if ($_ -match '^\s*([^#][^=]+)=(.*)$') {
            [System.Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim())
        }
    }
}

$BASE = "https://oyatbvqpilvbhqpiafwp.supabase.co/functions/v1"
$ANON = $env:SUPABASE_ANON_KEY
if (-not $ANON) { Write-Error "SUPABASE_ANON_KEY 없음 — .env 확인"; exit 1 }

$headers = @{ "apikey" = $ANON; "Authorization" = "Bearer $ANON"; "Content-Type" = "application/json" }
$fn = if ($Action -eq "pool") { "game-generate-pool" } else { "game-resolve" }

Write-Host "[$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')] $fn 호출 중..."
try {
    $resp = Invoke-RestMethod -Method Post -Uri "$BASE/$fn" -Headers $headers -Body "{}"
    $resp | ConvertTo-Json -Depth 5
    Write-Host "[OK] $fn 완료"
} catch {
    Write-Error "[FAIL] $fn 오류: $_"
    exit 1
}
