Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force -Path "$PSScriptRoot\icons" | Out-Null
foreach ($sz in 192,512) {
  $bmp = New-Object System.Drawing.Bitmap $sz,$sz
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAlias'
  $g.Clear([System.Drawing.ColorTranslator]::FromHtml('#0a0a0a'))
  $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#22c55e'))
  $m = [int]($sz*0.12)
  $g.FillEllipse($brush, $m, $m, $sz-2*$m, $sz-2*$m)
  $f = New-Object System.Drawing.Font('Arial', [single]($sz*0.34), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $sf = New-Object System.Drawing.StringFormat; $sf.Alignment='Center'; $sf.LineAlignment='Center'
  $dark = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#04210f'))
  $g.DrawString('HK', $f, $dark, (New-Object System.Drawing.RectangleF 0,0,$sz,$sz), $sf)
  $bmp.Save("$PSScriptRoot\icons\icon-$sz.png", [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
