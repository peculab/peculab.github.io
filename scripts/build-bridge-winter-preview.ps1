# Run with Windows PowerShell to regenerate the social preview.
Add-Type -AssemblyName System.Drawing
$assets = Join-Path (Split-Path $PSScriptRoot) 'assets'
$bitmap = [Drawing.Bitmap]::new(1200, 630)
$graphics = [Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
function Color($hex) { [Drawing.ColorTranslator]::FromHtml($hex) }
function Draw-Label($label, $size, $hex, $x, $y, $style = 'Regular') {
    $font = [Drawing.Font]::new('Segoe UI', $size, [Drawing.FontStyle]$style, [Drawing.GraphicsUnit]::Pixel)
    $brush = [Drawing.SolidBrush]::new((Color $hex))
    try { $graphics.DrawString($label, $font, $brush, $x, $y) }
    finally { $brush.Dispose(); $font.Dispose() }
}
$grid = [Drawing.Pen]::new((Color '#263950'), 1)
$orbit = [Drawing.Pen]::new((Color '#587295'), 2)
$connection = [Drawing.Pen]::new((Color '#8deaf0'), 3)
$node = [Drawing.SolidBrush]::new((Color '#8deaf0'))
$logo = [Drawing.Image]::FromFile((Join-Path $assets 'peculab-mark-clean.png'))
$logoBackground = [Drawing.SolidBrush]::new([Drawing.Color]::White)
try {
    $graphics.Clear((Color '#0d192d'))
    for ($x = 842; $x -lt 1200; $x += 24) { $graphics.DrawLine($grid, $x, 0, $x, 630) }
    for ($y = 18; $y -lt 630; $y += 24) { $graphics.DrawLine($grid, 842, $y, 1200, $y) }
    $graphics.DrawEllipse($orbit, 865, 148, 310, 310)
    $graphics.DrawEllipse($orbit, 932, 148, 176, 310)
    $graphics.DrawEllipse($orbit, 865, 230, 310, 146)
    $graphics.DrawBezier($connection, 884, 336, 926, 160, 1020, 172, 1114, 237)
    $graphics.FillEllipse($node, 878, 330, 12, 12)
    $graphics.FillEllipse($node, 1108, 231, 12, 12)
    $graphics.FillRectangle($logoBackground, 68, 57, 42, 42)
    $graphics.DrawImage($logo, 68, 57, 42, 42)
    Draw-Label 'PecuLab' 29 '#f1f5ff' 126 57 'Bold'
    Draw-Label "Taiwan$([char]0x2013)Seattle" 89 '#f1f5ff' 61 118 'Bold'
    Draw-Label 'Bridge' 89 '#f1f5ff' 61 210 'Bold'
    Draw-Label '2027 Winter Online Hackathon' 38 '#c5b4ff' 68 330 'Bold'
    Draw-Label 'Beyond Competition, Toward Collaboration.' 31 '#8deaf0' 68 406 'Bold'
    Draw-Label 'Program Proposal & Call for International Collaboration' 25 '#bbc9df' 68 488
    Draw-Label 'TAIWAN' 18 '#f1f5ff' 878 360 'Bold'
    Draw-Label 'SEATTLE' 18 '#f1f5ff' 1085 201 'Bold'
    $bitmap.Save((Join-Path $assets 'bridge-winter-2027-preview.png'), [Drawing.Imaging.ImageFormat]::Png)
} finally {
    foreach ($resource in @($logoBackground, $logo, $node, $connection, $orbit, $grid, $graphics, $bitmap)) {
        $resource.Dispose()
    }
}
