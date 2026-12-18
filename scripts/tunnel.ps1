# Mo duong ham Cloudflare tam (trycloudflare.com) toi giao dien web.
# Chi dua link khi ten mien da duoc cap va trang tra loi that.
# Duong ham song cung cua so nay: dong cua so la tat link.
param([int]$Port = 3200, [int]$MaxTunnels = 3, [int]$LimitMinutes = 20)

$ErrorActionPreference = 'Stop'
$curl = Join-Path $env:SystemRoot 'System32\curl.exe'
$launcher = Join-Path (Split-Path $PSScriptRoot) 'chay-server.bat'
$script:tunnels = @()

function Find-Cloudflared {
  $cmd = Get-Command cloudflared.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  foreach ($dir in ${env:ProgramFiles(x86)}, $env:ProgramFiles) {
    $path = Join-Path $dir 'cloudflared\cloudflared.exe'
    if (Test-Path $path) { return $path }
  }
}

function Start-Tunnel([string]$Exe) {
  $log = Join-Path $env:TEMP "chamcong-tunnel-$PID-$(Get-Random).log"
  $proc = Start-Process $Exe -NoNewWindow -PassThru -RedirectStandardError $log `
    -ArgumentList 'tunnel', '--no-autoupdate', '--url', "http://localhost:$Port"
  $null = $proc.Handle
  $script:tunnels += [pscustomobject]@{ Proc = $proc; Log = $log; HostName = $null }
}

# Chi tat duong ham do chinh cua so nay mo, tru cai can giu lai
function Stop-Tunnels($Keep) {
  foreach ($t in $script:tunnels) {
    if ($t -eq $Keep) { continue }
    if (-not $t.Proc.HasExited) {
      Stop-Process -Id $t.Proc.Id -Force -ErrorAction SilentlyContinue
      $t.Proc.WaitForExit(5000) | Out-Null
    }
    Remove-Item $t.Log -ErrorAction SilentlyContinue
  }
  $script:tunnels = @($Keep | Where-Object { $_ })
}

function Read-HostName($Tunnel) {
  $text = Get-Content $Tunnel.Log -Raw -ErrorAction SilentlyContinue
  if ($text -match 'Registered tunnel connection' -and
      $text -match 'https://([a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com)') { return $Matches[1] }
}

# Hoi thang may chu ten mien cua Cloudflare: hoi DNS cua may se bi nho ket qua "khong ton tai".
function Get-TunnelIp([string]$HostName) {
  foreach ($ns in 'kevin.ns.cloudflare.com', '1.1.1.1') {
    try {
      $a = Resolve-DnsName $HostName -Type A -Server $ns -DnsOnly -QuickTimeout -ErrorAction Stop |
        Where-Object { $_.IPAddress } | Select-Object -First 1
      if ($a) { return $a.IPAddress }
      return
    } catch {
      if ($_.Exception.Message -match 'does not exist') { return }
    }
  }
}

function Test-Link([string]$HostName, [string]$Ip) {
  $code = & $curl -s -o NUL -w '%{http_code}' --max-time 15 --resolve "${HostName}:443:$Ip" "https://$HostName/dang-nhap"
  return $code -eq '200'
}

# Hai cua so server co the bi dong nham: thay tat thi bat lai, link van giu nguyen.
function Test-Server {
  # /api/auth/me tra 401 khi ca giao dien lan backend cung song
  $code = & $curl -s -o NUL -w '%{http_code}' --max-time 10 "http://127.0.0.1:$Port/api/auth/me"
  return $code -eq '401'
}
function Repair-Server {
  if (Test-Server) { return }
  Start-Sleep -Seconds 3
  if (Test-Server) { return }
  Write-Host "  $(Get-Date -Format HH:mm:ss) Server bi tat, dang bat lai..." -ForegroundColor Red
  # Khong noi ong (|) va khong dung -Wait: ca hai deu cho luon cua so server nen se treo.
  $run = Start-Process $launcher -ArgumentList 'khong-mo-web' -WindowStyle Hidden -PassThru
  if (-not $run.WaitForExit(120000)) { Stop-Process -Id $run.Id -Force -ErrorAction SilentlyContinue }
  if (Test-Server) { Write-Host '  Server da chay lai, link khong doi.' -ForegroundColor Green }
}

# Cloudflare hay cap link cham hoac cap link khong bao gio song. Mo them toi da
# $MaxTunnels duong ham, moi cai cach nhau 1 phut; cai nao song truoc thi dung.
function Open-Tunnel([string]$Exe) {
  $start = Get-Date
  $opened = 0
  $shown = 0
  while (((Get-Date) - $start).TotalMinutes -lt $LimitMinutes) {
    Repair-Server
    $waited = ((Get-Date) - $start).TotalSeconds
    if ($opened -lt $MaxTunnels -and $waited -ge 60 * $opened) {
      Start-Tunnel $Exe
      $opened++
      Write-Host "  Dang xin link Cloudflare ($opened/$MaxTunnels)..."
    }
    foreach ($t in $script:tunnels) {
      if ($t.Proc.HasExited) { continue }
      if (-not $t.HostName) { $t.HostName = Read-HostName $t }
      if (-not $t.HostName) { continue }
      $ip = Get-TunnelIp $t.HostName
      if ($ip -and (Test-Link $t.HostName $ip)) { Stop-Tunnels $t; return $t }
    }
    if ($opened -eq $MaxTunnels -and -not ($script:tunnels | Where-Object { -not $_.Proc.HasExited })) { break }
    $minute = [math]::Floor($waited / 60)
    if ($minute -gt $shown) {
      $shown = $minute
      Write-Host "  Da cho $minute phut. Thuong vai giay, co luc Cloudflare can 5-10 phut."
    }
    Start-Sleep -Seconds 4
  }
  Stop-Tunnels
}

# Don log cu; log cua duong ham dang chay bi khoa nen khong mat
Remove-Item (Join-Path $env:TEMP 'chamcong-tunnel-*.log') -ErrorAction SilentlyContinue
$exe = Find-Cloudflared
if (-not $exe) {
  Write-Host '  [LOI] May chua cai cloudflared. Mo PowerShell va chay:'
  Write-Host '        winget install --id Cloudflare.cloudflared'
  exit 1
}

try {
  while ($true) {
    $live = Open-Tunnel $exe
    if (-not $live) {
      Write-Host '  [LOI] Cloudflare chua cap duoc link. Kiem tra mang, hoac doi mot luc roi chay lai.'
      exit 1
    }
    $link = "https://$($live.HostName)"

    Write-Host ''
    Write-Host '  ==========================================================' -ForegroundColor Green
    Write-Host '   DEPLOY XONG! Link da chay:' -ForegroundColor Green
    Write-Host "   $link" -ForegroundColor Yellow
    Write-Host "   $link/kiosk" -ForegroundColor Yellow
    Write-Host '  ==========================================================' -ForegroundColor Green
    try { Set-Clipboard $link; Write-Host '  Da chep link, chi can dan (Ctrl+V) de gui.' } catch { }
    Write-Host '  GIU CUA SO NAY MO. Dong cua so la link tat.'
    Start-Process $link

    while (-not $live.Proc.WaitForExit(15000)) { Repair-Server }
    Write-Host ''
    Stop-Tunnels
    Write-Host '  Duong ham bi ngat, dang mo lai. Link se DOI sang link moi.' -ForegroundColor Red
  }
} finally {
  Stop-Tunnels
}
