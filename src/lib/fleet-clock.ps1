param(
  [Parameter(Mandatory = $true)]
  [string]$ImagePath,
  [Parameter(Mandatory = $true)]
  [string]$OutPath
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$img = [System.Drawing.Bitmap]::FromFile((Resolve-Path -LiteralPath $ImagePath).Path)
try {
  $w = [Math]::Max(40, [int]($img.Width * 0.22))
  $h = [Math]::Max(24, [int]($img.Height * 0.08))
  $x = [Math]::Max(0, $img.Width - $w - [int]($img.Width * 0.08))
  $y = [Math]::Max(0, $img.Height - $h - [int]($img.Height * 0.04))
  $scale = 4
  $bmp = New-Object System.Drawing.Bitmap ($w * $scale), ($h * $scale)
  try {
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $dest = New-Object System.Drawing.Rectangle 0, 0, ($w * $scale), ($h * $scale)
    $srcRect = New-Object System.Drawing.Rectangle $x, $y, $w, $h
    $g.DrawImage($img, $dest, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
    $g.Dispose()
    for ($py = 0; $py -lt $bmp.Height; $py++) {
      for ($px = 0; $px -lt $bmp.Width; $px++) {
        $c = $bmp.GetPixel($px, $py)
        $lum = [int](($c.R + $c.G + $c.B) / 3)
        if ($lum -lt 210) {
          $bmp.SetPixel($px, $py, [System.Drawing.Color]::Black)
        } else {
          $bmp.SetPixel($px, $py, [System.Drawing.Color]::White)
        }
      }
    }
    $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $bmp.Dispose()
  }
} finally {
  $img.Dispose()
}
