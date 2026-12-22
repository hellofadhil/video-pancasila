# Potong salinan ringan dari video wawancara >100 MB agar lolos batas upload GitHub
# File asli TIDAK dihapus — disimpan di assets/wawancara-raw/

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$rawDir = Join-Path $root "assets\wawancara-raw"
$outDir = Join-Path $root "assets\wawancara"

New-Item -ItemType Directory -Force -Path $rawDir | Out-Null

# Pindahkan file asli >100MB ke folder backup bila masih ada di assets/wawancara
foreach ($name in @("transum-2.mp4", "pribadi-1.mp4")) {
  $src = Join-Path $outDir $name
  $bak = Join-Path $rawDir $name
  if ((Test-Path $src) -and (-not (Test-Path $bak))) {
    $sizeMB = (Get-Item $src).Length / 1MB
    if ($sizeMB -gt 100) {
      Write-Host "Membackup file asli $name ($([Math]::Round($sizeMB,1)) MB) ke assets/wawancara-raw/..."
      Move-Item $src $bak
    }
  }
}

$t2 = Join-Path $rawDir "transum-2.mp4"
$p1 = Join-Path $rawDir "pribadi-1.mp4"

# 1. transum-2-s11.mp4 (dipakai di Scene 11: 140s - 166s)
if (Test-Path $t2) {
  Write-Host "Membuat transum-2-s11.mp4 (26s, 1080p ringan)..."
  & ffmpeg -y -ss 139.5 -t 27 -i $t2 -an -c:v libx264 -crf 21 -preset medium -r 30 -g 30 -movflags +faststart (Join-Path $outDir "transum-2-s11.mp4")

  Write-Host "Membuat transum-2-s12.mp4 (5s, 1080p ringan)..."
  & ffmpeg -y -ss 84.5 -t 5 -i $t2 -an -c:v libx264 -crf 21 -preset medium -r 30 -g 30 -movflags +faststart (Join-Path $outDir "transum-2-s12.mp4")
} else {
  Write-Warning "File backup transum-2.mp4 tidak ditemukan di $rawDir"
}

# 2. pribadi-1-trimmed.mp4 (dipakai di Scene 11 & 12: 37s - 63s)
if (Test-Path $p1) {
  Write-Host "Membuat pribadi-1-trimmed.mp4 (27s, 1080p ringan)..."
  & ffmpeg -y -ss 36.5 -t 27 -i $p1 -an -c:v libx264 -crf 21 -preset medium -r 30 -g 30 -movflags +faststart (Join-Path $outDir "pribadi-1-trimmed.mp4")
} else {
  Write-Warning "File backup pribadi-1.mp4 tidak ditemukan di $rawDir"
}

Write-Host "`nSelesai! Ukuran hasil:"
Get-ChildItem $outDir -Filter "*.mp4" | Select-Object Name, @{N='MB';E={[Math]::Round($_.Length/1MB,1)}} | Format-Table -AutoSize
Write-Host "Selanjutnya update src & data-media-start di scene-11-wawancara.html (0.5 / 0.5) & scene-12-proses.html (0.5 / 13.5) ke file *-s11 / *-s12 / *-trimmed."
