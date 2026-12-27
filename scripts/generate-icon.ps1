# Generates crisp multi-resolution Windows 11 .ico and 256x256 .png brand icons for MinBrowser
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot "..\apps\browser\build"
New-Item -ItemType Directory -Force $outDir | Out-Null

function Render-IconPngBytes([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)

  $s = [float]$size
  $pad = $s * 0.06
  $rectW = $s - ($pad * 2)
  $rad = $s * 0.22

  # Rounded architectural Nordic Slate tile (#182028)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $rad * 2
  $path.AddArc($pad, $pad, $d, $d, 180, 90)
  $path.AddArc($pad + $rectW - $d, $pad, $d, $d, 270, 90)
  $path.AddArc($pad + $rectW - $d, $pad + $rectW - $d, $d, $d, 0, 90)
  $path.AddArc($pad, $pad + $rectW - $d, $d, $d, 90, 90)
  $path.CloseFigure()

  $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.PointF(0, 0)),
    (New-Object System.Drawing.PointF($s, $s)),
    [System.Drawing.Color]::FromArgb(255, 29, 39, 49),
    [System.Drawing.Color]::FromArgb(255, 19, 25, 32)
  )
  $g.FillPath($bgBrush, $path)

  $rimPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(110, 125, 166, 184), [Math]::Max(1.0, $s * 0.02))
  $g.DrawPath($rimPen, $path)

  # Geometric MinBrowser "M" prism mark
  $strokeW = [Math]::Max(1.6, $s * 0.088)
  $mainPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 238, 242, 246), $strokeW)
  $mainPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $mainPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $mainPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

  $accentPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 125, 166, 184), $strokeW)
  $accentPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $accentPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round

  $pts = @(
    (New-Object System.Drawing.PointF(($s * 0.25), ($s * 0.72))),
    (New-Object System.Drawing.PointF(($s * 0.25), ($s * 0.29))),
    (New-Object System.Drawing.PointF(($s * 0.50), ($s * 0.54))),
    (New-Object System.Drawing.PointF(($s * 0.75), ($s * 0.29))),
    (New-Object System.Drawing.PointF(($s * 0.75), ($s * 0.72)))
  )
  $g.DrawLines($mainPen, $pts)
  $g.DrawLine($accentPen, ($s * 0.50), ($s * 0.54), ($s * 0.50), ($s * 0.74))

  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $bytes = $ms.ToArray()

  $ms.Dispose(); $accentPen.Dispose(); $mainPen.Dispose(); $rimPen.Dispose(); $bgBrush.Dispose(); $path.Dispose(); $g.Dispose(); $bmp.Dispose()
  return ,$bytes
}

$sizes = @(256, 128, 64, 48, 32, 16)
$pngBlobs = @()
foreach ($sz in $sizes) {
  $b = Render-IconPngBytes $sz
  $pngBlobs += ,$b
  if ($sz -eq 256) {
    [System.IO.File]::WriteAllBytes((Join-Path $outDir "icon.png"), $b)
  }
}

# Assemble standard Vista/Win11 PNG-compressed multi-image ICO container
$icoMs = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($icoMs)
$bw.Write([UInt16]0)             # Reserved
$bw.Write([UInt16]1)             # Type = ICO
$bw.Write([UInt16]$sizes.Count)  # Image count

$dataOffset = 6 + (16 * $sizes.Count)
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $sz = $sizes[$i]
  $blob = $pngBlobs[$i]
  $dim = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
  $bw.Write($dim)                 # Width
  $bw.Write($dim)                 # Height
  $bw.Write([byte]0)              # Color count
  $bw.Write([byte]0)              # Reserved
  $bw.Write([UInt16]1)            # Planes
  $bw.Write([UInt16]32)           # BitCount
  $bw.Write([UInt32]$blob.Length) # Size in bytes
  $bw.Write([UInt32]$dataOffset)  # File offset
  $dataOffset += $blob.Length
}
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $bw.Write($pngBlobs[$i])
}
$bw.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $outDir "icon.ico"), $icoMs.ToArray())
$bw.Dispose(); $icoMs.Dispose()
Write-Output "Generated icon.ico and icon.png in $outDir"
