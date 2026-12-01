param(
  [Parameter(Mandatory)][string]$Manifest,
  [Parameter(Mandatory)][string]$Output,
  [switch]$Hard
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$manifestFile = Get-Item -LiteralPath $Manifest
$rows = Get-Content -LiteralPath $manifestFile.FullName -Raw | ConvertFrom-Json
$outputDir = [IO.Directory]::CreateDirectory([IO.Path]::GetFullPath($Output))
$clues = [IO.Directory]::CreateDirectory((Join-Path $outputDir 'clues'))
$originals = [IO.Directory]::CreateDirectory((Join-Path $outputDir 'originals'))
$fractions = if ($Hard) {
  @(0.0025, 0.006, 0.012, 0.025, 0.05, 0.10, 0.20, 0.35, 0.55, 0.75, 1.00)
} else {
  @(0.02, 0.10, 0.20, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.90, 1.00)
}

function Export-Crop($Image, $Crop, [int]$Pixels, [string]$Path) {
  $bitmap = [Drawing.Bitmap]::new($Pixels, $Pixels, [Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  $stream = [IO.MemoryStream]::new()
  $clean = [IO.MemoryStream]::new()
  try {
    $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.DrawImage($Image, [Drawing.Rectangle]::new(0, 0, $Pixels, $Pixels), $Crop, [Drawing.GraphicsUnit]::Pixel)
    $bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
    $bytes = $stream.ToArray()
    $clean.Write($bytes, 0, 8)
    for ($offset = 8; $offset -lt $bytes.Length; $offset += $chunk) {
      $length = [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($bytes, $offset))
      $chunk = $length + 12
      $type = [Text.Encoding]::ASCII.GetString($bytes, $offset + 4, 4)
      if ($type -in 'IHDR', 'IDAT', 'IEND') { $clean.Write($bytes, $offset, $chunk) }
    }
    [IO.File]::WriteAllBytes($Path, $clean.ToArray())
  } finally {
    $clean.Dispose(); $stream.Dispose(); $graphics.Dispose(); $bitmap.Dispose()
  }
}

$seed = @(foreach ($row in $rows) {
  $img = [Drawing.Image]::FromFile((Join-Path $manifestFile.DirectoryName $row.source))
  try {
    if ($img.Width -ne $img.Height -or $row.x -lt 0 -or $row.x -gt 1 -or $row.y -lt 0 -or $row.y -gt 1) {
      throw 'Provide square originals and normalized crop anchors.'
    }
    $edge = $img.Width
    $id = [guid]::NewGuid().ToString()
    $original = $id + '.png'
    Export-Crop $img ([Drawing.Rectangle]::new(0, 0, $edge, $edge)) $edge (Join-Path $originals $original)
    $keys = foreach ($fraction in $fractions) {
      $size = [int][Math]::Round($edge * [Math]::Sqrt($fraction))
      $x = [int][Math]::Max(0, [Math]::Min($edge - $size, $row.x * $edge - $size / 2))
      $y = [int][Math]::Max(0, [Math]::Min($edge - $size, $row.y * $edge - $size / 2))
      $key = [guid]::NewGuid().ToString() + '.png'
      Export-Crop $img ([Drawing.Rectangle]::new($x, $y, $size, $size)) 640 (Join-Path $clues $key)
      $key
    }
    @{
      id = $id; schoolDate = $row.schoolDate; normalizedAnswer = ($row.answer.ToLowerInvariant() -replace '\s', '')
      originalKey = $original; cropKeys = @($keys)
    }
  } finally { $img.Dispose() }
})
if ($seed.Count -eq 1) {
  ConvertTo-Json -InputObject $seed[0] -Depth 4 | Set-Content -LiteralPath (Join-Path $outputDir 'seed.json') -Encoding utf8NoBOM
} else {
  ConvertTo-Json -InputObject $seed -Depth 4 | Set-Content -LiteralPath (Join-Path $outputDir 'seed.json') -Encoding utf8NoBOM
}
