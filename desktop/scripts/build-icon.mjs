import { mkdirSync, copyFileSync, existsSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pngToIco from 'png-to-ico'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const png = join(root, 'frontend', 'public', 'evercare-autozone-logo.png')
const jpg = join(root, 'frontend', 'public', 'evercare-autozone-logo.jpg')
const buildDir = join(root, 'desktop', 'build')
const iconPng = join(buildDir, 'icon.png')

if (!existsSync(png)) {
  throw new Error(`Company logo not found: ${png}`)
}

mkdirSync(buildDir, { recursive: true })
if (existsSync(jpg)) {
  copyFileSync(jpg, join(buildDir, 'evercare-autozone-logo.jpg'))
}

// Pad the 16:9 company logo into a 512x512 square PNG on #050608 so png-to-ico and NSIS build a valid icon.
const psScript = `
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile('${png.replace(/'/g, "''")}')
$size = 512
$bmp = New-Object System.Drawing.Bitmap($size, $size)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
$g.Clear([System.Drawing.Color]::FromArgb(255, 5, 6, 8))
$scale = [Math]::Min(($size - 24) / [double]$src.Width, ($size - 24) / [double]$src.Height)
$w = [int][Math]::Round($src.Width * $scale)
$h = [int][Math]::Round($src.Height * $scale)
$x = [int](($size - $w) / 2)
$y = [int](($size - $h) / 2)
$g.DrawImage($src, $x, $y, $w, $h)
$bmp.Save('${iconPng.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose()
$bmp.Dispose()
$src.Dispose()
`
execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], { stdio: 'inherit' })

const ico = await pngToIco(iconPng)
writeFileSync(join(buildDir, 'icon.ico'), ico)
console.log('Wrote desktop/build/icon.png (512x512) and desktop/build/icon.ico from the Evercare Autozone logo.')
