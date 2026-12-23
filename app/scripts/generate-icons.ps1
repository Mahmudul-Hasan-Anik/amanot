# Package the supplied N11 badge and its central mark for Expo.
Add-Type -AssemblyName System.Drawing
$assets = Join-Path $PSScriptRoot '../assets'
$source = [Drawing.Bitmap]::new((Join-Path $assets 'n11-logo-white.jpg'))
function Write-BrandAsset($name, $size, $background, $box) {
    $canvas = [Drawing.Bitmap]::new(1024,1024)
    $graphics = [Drawing.Graphics]::FromImage($canvas)
    $graphics.Clear($background)
    $graphics.InterpolationMode = 'HighQualityBicubic'
    $offset = (1024-$size)/2
    $graphics.DrawImage($source,[Drawing.Rectangle]::new($offset,$offset,$size,$size),$box,[Drawing.GraphicsUnit]::Pixel)
    $graphics.Dispose()
    $canvas.Save((Join-Path $assets $name),[Drawing.Imaging.ImageFormat]::Png)
    $canvas.Dispose()
}
# Clip the white margin around the shield.
$badge = [Drawing.Bitmap]::new(813,1133)
$graphics = [Drawing.Graphics]::FromImage($badge)
$path = [Drawing.Drawing2D.GraphicsPath]::new()
$path.AddPolygon([Drawing.Point[]]@('1,1','811,1','811,939','407,1131','1,939'))
$graphics.SetClip($path)
$graphics.DrawImage($source,-226,-141,$source.Width,$source.Height)
$graphics.Dispose()
$path.Dispose()
$badge.Save((Join-Path $assets 'logo-transparent.png'),[Drawing.Imaging.ImageFormat]::Png)
$badge.Dispose()
$mark = [Drawing.Rectangle]::new(315,201,616,616)
$green = [Drawing.Color]::FromArgb(27,44,22)
Write-BrandAsset 'icon.png' 752 $green $mark
Write-BrandAsset 'adaptive-icon.png' 502 Transparent $mark
$source.Dispose()
# Android themed icons use the alpha of the two white numerals.
$mask = [Drawing.Bitmap]::new(1024,1024)
$graphics = [Drawing.Graphics]::FromImage($mask)
$graphics.SmoothingMode = 'AntiAlias'
$graphics.FillPolygon([Drawing.Brushes]::White,[Drawing.Point[]]@('300,473','445,399','445,775','391,775','391,482','300,513'))
$graphics.FillPolygon([Drawing.Brushes]::White,[Drawing.Point[]]@('538,347','724,248','724,760','651,760','651,364','538,399'))
$graphics.Dispose()
$mask.Save((Join-Path $assets 'monochrome-icon.png'),[Drawing.Imaging.ImageFormat]::Png)
$mask.Dispose()

