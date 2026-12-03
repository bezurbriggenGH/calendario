# Dibuja el ícono del calendario (mismo estilo que la app) y lo guarda como
#   img\icono.ico  (acceso directo, varios tamaños)   img\icono-*.png  (ventana / barra de tareas)
# Uso: powershell -ExecutionPolicy Bypass -File tools\generar-icono.ps1
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $root 'img'
New-Item -ItemType Directory -Force $out | Out-Null

function New-RoundRect([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure(); return $p
}

function Draw-Icon([int]$s) {
  $bmp = New-Object System.Drawing.Bitmap $s, $s
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'HighQuality'; $g.Clear([System.Drawing.Color]::Transparent)
  $c = { param($hex) [System.Drawing.ColorTranslator]::FromHtml($hex) }

  $m = [Math]::Max(1, $s * 0.06)            # margen
  $w = $s - 2 * $m; $r = $s * 0.16           # tamaño y redondeo
  $hdr = $w * 0.30                            # alto de la franja superior

  # Cuerpo oscuro con borde sutil
  $body = New-RoundRect $m $m $w $w $r
  $g.FillPath((New-Object System.Drawing.SolidBrush (& $c '#17181b')), $body)
  # Franja superior violeta (la del acento de la app), recortada al cuerpo
  $g.SetClip($body)
  $g.FillRectangle((New-Object System.Drawing.SolidBrush (& $c '#9483c6')), $m, $m, $w, $hdr)
  $g.ResetClip()
  if ($s -ge 32) {
    $pen = New-Object System.Drawing.Pen ((& $c '#34353a')), ([Math]::Max(1, $s / 64))
    $g.DrawPath($pen, $body)
  }
  # Argollas
  if ($s -ge 24) {
    $rw = $w * 0.07; $rh = $hdr * 0.62
    foreach ($fx in 0.28, 0.65) {
      $ring = New-RoundRect ($m + $w * $fx) ($m - $rh * 0.35) $rw $rh ($rw / 2)
      $g.FillPath((New-Object System.Drawing.SolidBrush (& $c '#e4e4e4')), $ring)
    }
  }
  # Tilde verde (tarea hecha) en el cuerpo
  $pw = [Math]::Max(1.6, $s * 0.085)
  $pen = New-Object System.Drawing.Pen ((& $c '#6fbf8a')), $pw
  $pen.StartCap = 'Round'; $pen.EndCap = 'Round'; $pen.LineJoin = 'Round'
  $top = $m + $hdr; $bh = $w - $hdr
  $pts = @(
    (New-Object System.Drawing.PointF ($m + $w * 0.27), ($top + $bh * 0.52)),
    (New-Object System.Drawing.PointF ($m + $w * 0.44), ($top + $bh * 0.70)),
    (New-Object System.Drawing.PointF ($m + $w * 0.74), ($top + $bh * 0.30))
  )
  $g.DrawLines($pen, $pts)
  $g.Dispose()
  return $bmp
}

$sizes = 256, 128, 64, 48, 32, 24, 16
$pngs = @()
foreach ($s in $sizes) {
  $bmp = Draw-Icon $s
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $pngs += , $ms.ToArray()
  if ($s -in 256, 32) { $bmp.Save((Join-Path $out "icono-$s.png"), [System.Drawing.Imaging.ImageFormat]::Png) }
  $bmp.Dispose()
}

# Archivo .ico con las imágenes PNG adentro (formato que Windows acepta desde Vista)
$fs = [System.IO.File]::Create((Join-Path $out 'icono.ico'))
$bw = New-Object System.IO.BinaryWriter $fs
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $s = $sizes[$i]; $d = if ($s -ge 256) { 0 } else { $s }
  $bw.Write([byte]$d); $bw.Write([byte]$d); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([UInt16]1); $bw.Write([UInt16]32); $bw.Write([UInt32]$pngs[$i].Length); $bw.Write([UInt32]$offset)
  $offset += $pngs[$i].Length
}
foreach ($p in $pngs) { $bw.Write($p) }
$bw.Close()
"Ícono generado en $out"
