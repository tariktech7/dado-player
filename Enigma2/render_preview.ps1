$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$scenes = & python (Join-Path $PSScriptRoot 'preview_scenes.py')
if ($LASTEXITCODE -ne 0) { throw 'Vorschaudaten konnten nicht geladen werden.' }
$scenes = $scenes | ConvertFrom-Json
$out = New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot 'preview')
$brand = [Drawing.Image]::FromFile((Join-Path $PSScriptRoot 'plugin/usr/lib/enigma2/python/Plugins/Extensions/DadoPlayer/brand.png'))
$night = @('#272548', '#233c59', '#214942', '#4b2b47', '#4b3442', '#1d344c')
$dusk = @('#9c5884', '#3482a4', '#3c967f', '#c66a53', '#ad7650', '#507ba3')
$station = @('#347de2', '#c74a5a', '#23a38a', '#7b63d5', '#bb6e38', '#447eb8')

function Color([string]$hex) {
    if ($hex.Length -eq 9) {
        if ($hex.StartsWith('#ff')) { return [Drawing.Color]::Transparent }
        $hex = '#' + $hex.Substring(3)
    }
    return [Drawing.ColorTranslator]::FromHtml($hex)
}

function Write-Text($graphics, [Drawing.RectangleF]$rect, [string]$text, [int]$size, [string]$fg, [string]$align) {
    $font = [Drawing.Font]::new('Segoe UI', $size, [Drawing.FontStyle]::Regular, [Drawing.GraphicsUnit]::Pixel)
    $brush = [Drawing.SolidBrush]::new((Color $fg))
    $format = [Drawing.StringFormat]::new()
    $format.LineAlignment = 'Center'
    $format.Alignment = @{left='Near';right='Far';center='Center'}[$align]
    $format.FormatFlags = [Drawing.StringFormatFlags]::NoWrap
    $format.Trimming = 'EllipsisCharacter'
    $graphics.DrawString($text, $font, $brush, $rect, $format)
    $format.Dispose()
    $brush.Dispose()
    $font.Dispose()
}

function Write-Art($graphics, [Drawing.Rectangle]$rect, [string]$key) {
    if ($key -eq 'brand') {
        $graphics.DrawImage($brand, $rect)
        return
    }
    $parts = $key.Split(':')
    $index = [int]$parts[1] % $night.Count
    if ($parts[0] -eq 'station') {
        $brush = [Drawing.SolidBrush]::new((Color $station[$index]))
        $graphics.FillRectangle($brush, $rect)
        $brush.Dispose()
        Write-Text $graphics ([Drawing.RectangleF]$rect) $parts[2] ([int]($rect.Height*0.52)) '#ffffff' center
        return
    }
    $sky = [Drawing.Drawing2D.LinearGradientBrush]::new($rect, (Color $night[$index]), (Color $dusk[$index]), 90)
    $graphics.FillRectangle($sky, $rect)
    $sky.Dispose()
    $radius = [int]([Math]::Min($rect.Width,$rect.Height) * 0.30)
    $moon = [Drawing.SolidBrush]::new((Color '#ffdf9a'))
    $graphics.FillEllipse($moon, [int]($rect.X + $rect.Width*0.54 - $radius/2),
        [int]($rect.Y + $rect.Height*0.31 - $radius/2), $radius, $radius)
    $moon.Dispose()
    for ($layer = 0; $layer -lt 2; $layer++) {
        $xy = @(@(0,0.82),@(0.22,0.60),@(0.48,0.81),@(0.70,0.64),@(1,0.79),@(1,1),@(0,1))
        $points = [Drawing.Point[]]@($xy | ForEach-Object {
            [Drawing.Point]::new([int]($rect.X + $_[0]*$rect.Width),
                [int]([Math]::Min($rect.Bottom, $rect.Y + ($_[1]+$layer*.13)*$rect.Height)))
        })
        $mountain = [Drawing.SolidBrush]::new((Color @($night[$index], '#152637')[$layer]))
        $graphics.FillPolygon($mountain, $points)
        $mountain.Dispose()
    }
}

foreach ($scene in $scenes) {
    $image = [Drawing.Bitmap]::new([int]$scene.size[0], [int]$scene.size[1])
    $graphics = [Drawing.Graphics]::FromImage($image)
    $graphics.SmoothingMode = 'AntiAlias'
    $graphics.TextRenderingHint = 'AntiAliasGridFit'
    $graphics.InterpolationMode = 'HighQualityBicubic'
    if ($scene.player) {
        Write-Art $graphics ([Drawing.Rectangle]::new(0,0,$image.Width,$image.Height)) 'poster:5'
    }
    foreach ($op in $scene.commands) {
        $x = [int]$op[1][0] + [int]$scene.skin_origin[0]
        $y = [int]$op[1][1] + [int]$scene.skin_origin[1]
        $rect = [Drawing.Rectangle]::new($x,$y,[int]$op[1][2],[int]$op[1][3])
        if ($op[0] -eq 'fill' -and $op[2] -ne '#ff000000') {
            $brush = [Drawing.SolidBrush]::new((Color $op[2]))
            $graphics.FillRectangle($brush, $rect)
            $brush.Dispose()
        } elseif ($op[0] -eq 'text') {
            Write-Text $graphics ([Drawing.RectangleF]$rect) $op[2] $op[3] $op[4] $op[6]
        }
    }
    foreach ($op in $scene.commands | Where-Object { $_[0] -in 'art','icon' }) {
        $x = [int]$op[1][0] + [int]$scene.skin_origin[0]
        $y = [int]$op[1][1] + [int]$scene.skin_origin[1]
        $rect = [Drawing.Rectangle]::new($x,$y,[int]$op[1][2],[int]$op[1][3])
        if ($op[0] -eq 'icon') {
            $resolution = ($scene.name -split '-')[-1]
            $iconPath = Join-Path $PSScriptRoot "plugin/usr/lib/enigma2/python/Plugins/Extensions/DadoPlayer/icons/$($op[2])-$resolution.png"
            $symbol = [Drawing.Image]::FromFile($iconPath)
            $graphics.DrawImage($symbol, $rect)
            $symbol.Dispose()
        } else {
            Write-Art $graphics $rect $op[2]
        }
    }
    $image.Save((Join-Path $out.FullName ($scene.name + '.png')), [Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose()
    $image.Dispose()
}
$brand.Dispose()
'{0} PNG-Dateien gerendert.' -f $scenes.Count
