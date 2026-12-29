import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createCanvas, Path2D, PathOp } from '@napi-rs/canvas'
import { PNG } from 'pngjs'
import {
  encodeIco,
  ICO_FRAME_SIZES
} from '../../config/scripts/desktop-distribution/windows/trim-windows-icon-source.mjs'
import { ORCAX_MARK } from '../../src/shared/app-lifecycle/identity/orcax-mark.ts'

const tile = new Path2D(
  'M50 0 H62 C72 0 78 0 83.3 2 C90.4 4.48 95.52 9.6 98 16.7 C100 22 100 28 100 38 V62 C100 72 100 78 98 83.3 C95.52 90.4 90.4 95.52 83.3 98 C78 100 72 100 62 100 H38 C28 100 22 100 16.7 98 C9.6 95.52 4.48 90.4 2 83.3 C0 78 0 72 0 62 V38 C0 28 0 22 2 16.7 C4.48 9.6 9.6 4.48 16.7 2 C22 0 28 0 38 0Z'
)
const whale = new Path2D(ORCAX_MARK.whale)
const diagonal = new Path2D(ORCAX_MARK.diagonal)
const monochrome = new Path2D(ORCAX_MARK.monochrome)
const palettes = {
  classic: ['#363636', '#181818', '#000000'],
  blue: ['#159bff', '#1656ed', '#152d9e', '#62f3ff99', '#6345ff99'],
  watercolor: ['#39c9d3', '#088bbe', '#1851a2', '#96ffdbb0', '#3142ebb0'],
  development: ['#354968', '#232943', '#111632', '#ad96ff9a', '#953dee87']
}
const accents = {
  classic: ['#cefffd', '#77fbff', '#23ddff', '#008dd5', '#25ceff', '#047cff', '#113fe7'],
  blue: ['#ffffff', '#93fffb', '#3bf6db', '#29d3ec', '#baffff'],
  watercolor: ['#fffedf', '#fff3aa', '#ffbf80', '#ffaff5', '#ffe3fc'],
  development: ['#fff1b2', '#ffba5c', '#ff8257']
}

function gradient(axis, ...colors) {
  colors.forEach((color, index) => axis.addColorStop(index / (colors.length - 1), color))
  return axis
}

function paint(c, path, color) {
  c.fillStyle = color
  c.fill(path)
}

function bevel(c, path, size, edge, light, shade) {
  // Cast the shadow of the surrounding cutout onto the inner edge of the shape.
  const outside = new Path2D('M-50 -50H150V150H-50Z').op(path, PathOp.Difference).asWinding()
  c.save()
  c.clip(path)
  c.fillStyle = '#fff'
  c.shadowBlur = size * 0.009
  c.shadowOffsetY = size * 0.012
  c.shadowColor = light
  c.fill(outside)
  c.shadowOffsetY = -size * 0.01
  c.shadowColor = shade
  c.fill(outside)
  c.shadowColor = 'transparent'
  c.strokeStyle = edge
  c.lineWidth = 1
  c.lineJoin = 'round'
  c.stroke(path)
  c.restore()
}

function drawTile(c, size, style, square) {
  const [top, mid, bottom, light, glow] = palettes[style]
  const path = square ? new Path2D('M0 0H100V100H0Z') : tile
  if (!square) {
    c.shadowColor = '#00000040'
    c.shadowBlur = size / 32
    c.shadowOffsetY = size / 128
  }
  const axis =
    style === 'classic'
      ? c.createLinearGradient(50, 0, 50, 72)
      : c.createLinearGradient(18, 0, 74, 100)
  paint(c, path, gradient(axis, top, mid, bottom))
  c.shadowColor = 'transparent'
  c.clip(path)
  function wash(x, y, radius, color) {
    c.fillStyle = gradient(
      c.createRadialGradient(x, y, 0, x, y, radius),
      color,
      `${color.slice(0, 7)}00`
    )
    c.fill(path)
  }
  if (light && glow) {
    wash(17, 1, 82, light)
    wash(95, 95, 70, glow)
  }
  if (style === 'watercolor') {
    wash(34, 95, 60, '#8ae0ffee')
    wash(76, 12, 47, '#eeebffbd')
    wash(72, 78, 51, '#9341ef9a')
  }
  if (!square) {
    const edge = gradient(
      c.createLinearGradient(0, 0, 100, 84),
      '#ffffff82',
      '#ffffff0b',
      '#0001',
      '#ffffff65'
    )
    bevel(c, path, size, edge, '#ffffff49', '#ffffff22')
  }
}

function drawMark(c, size, width, style, ink) {
  const accent = gradient(c.createLinearGradient(15, 16, 83, 80), ...accents[style])
  // At menu-bar and favicon sizes the fin would otherwise be a fraction of a pixel wide.
  if (width < 64) {
    const pixel = 100 / width
    c.lineJoin = 'round'
    c.lineWidth = 0.45 * pixel
    c.strokeStyle = ink ?? '#fff'
    c.stroke(ink ? monochrome : whale)
    if (!ink) {
      c.lineWidth = 0.2 * pixel
      c.strokeStyle = accent
      c.stroke(diagonal)
    }
  }
  if (ink) {
    paint(c, monochrome, ink)
    return
  }
  const shadow = style === 'classic' ? '#000000bc' : '#00155680'
  function relief(path, color, edge, shade) {
    c.save()
    c.shadowColor = shadow
    c.shadowOffsetY = size * 0.012
    c.shadowBlur = size * 0.028
    paint(c, path, color)
    c.restore()
    bevel(c, path, size, edge, '#fff', shade)
  }
  relief(diagonal, accent, '#ffffff59', '#00226366')
  c.save()
  c.clip(diagonal)
  c.strokeStyle = shadow
  c.lineWidth = 1.1
  c.stroke(whale)
  c.restore()
  const silver = gradient(
    c.createLinearGradient(50, 29, 50, 75),
    '#fff',
    '#fbfbfb',
    '#eee',
    '#ddd',
    '#bcbdbf'
  )
  relief(whale, silver, '#77777748', '#00000029')
}

function render(
  width,
  { height = width, style = 'classic', inset = 0, layer, ink, scale = 1 } = {}
) {
  const factor = width < 128 ? 4 : 1
  const source = createCanvas(width * factor, height * factor)
  const c = source.getContext('2d')
  const side = source.width * (1 - inset * 2)
  c.translate(source.width / 2, source.height / 2)
  c.scale(side / 100, side / 100)
  c.translate(-50, -50)
  if (!ink && layer !== 'foreground') {
    drawTile(c, source.width, style, inset === 0)
  }
  if (layer !== 'background') {
    c.translate(50, 50)
    c.scale(scale, scale)
    c.translate(-50, -50)
    drawMark(c, side * scale, width, style, ink)
  }
  if (factor === 1) {
    return source
  }
  const reduced = createCanvas(width, height)
  const ctx = reduced.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, width, height)
  return reduced
}

function png(file, width, options) {
  writeFileSync(file, render(width, options).toBuffer('image/png'))
}

const iconset = process.argv[2]
const mac = { inset: 100 / 1024 }
const desktop = { inset: 0.025 }
for (const side of [16, 32, 128, 256, 512]) {
  for (const ratio of [1, 2]) {
    const name = `icon_${side}x${side}${ratio === 2 ? '@2x' : ''}.png`
    png(join(iconset, name), side * ratio, side <= 32 ? desktop : mac)
  }
}
png('resources/build/icon.png', 1024, mac)
const ico = encodeIco(
  ICO_FRAME_SIZES.map((size) => PNG.sync.read(render(size, desktop).toBuffer('image/png')))
)
writeFileSync('resources/build/icon.ico', ico)
writeFileSync('docs/site/public/docs/favicon.ico', ico)
png('resources/icon.png', 256, mac)
png('resources/icon-dev.png', 256, { ...desktop, style: 'development' })
png('resources/icon-dev-mac.png', 256, { ...mac, style: 'development' })
png('resources/app-icons/orca-watercolor.png', 1024, { ...desktop, style: 'watercolor' })
png('resources/app-icons/orca-watercolor-mac.png', 1024, { ...mac, style: 'watercolor' })
png('resources/app-icons/orca-blue.png', 1024, { ...mac, style: 'blue' })
for (const style of ['blue', 'watercolor']) {
  const preview = render(256, { ...mac, style })
  writeFileSync(
    `src/renderer/src/assets/app-icons/orca-${style}-preview.webp`,
    preview.toBuffer('image/webp', 95)
  )
}
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${ORCAX_MARK.viewBox}" width="${ORCAX_MARK.width}" height="${ORCAX_MARK.height}">
  <path fill="#fff" d="${ORCAX_MARK.monochrome}"/>
</svg>\n`
writeFileSync('resources/logo.svg', svg)
writeFileSync(
  'resources/icon-source/icon.icon/Assets/logo.svg',
  svg.replace('width="94" height="70"', 'width="282" height="210"')
)
writeFileSync('docs/site/public/docs/logo.svg', svg)
for (const scale of [1, 2]) {
  png(`resources/tray/orca-menu-barTemplate${scale === 2 ? '@2x' : ''}.png`, 20 * scale, {
    height: 16 * scale,
    ink: '#000',
    scale: 0.96
  })
}

// A square iOS icon must have no alpha channel, including when all its pixels are opaque.
const mobile = PNG.sync.read(render(1024).toBuffer('image/png'))
writeFileSync('mobile/assets/icon.png', PNG.sync.write(mobile, { colorType: 2 }))
png('mobile/assets/favicon.png', 48, desktop)
png('mobile/assets/splash-icon.png', 400, { height: 336, layer: 'foreground' })
png('mobile/assets/notification-icon.png', 96, { ink: '#fff' })
// Keep the diagonal and its shadow inside Android's 66/108 safe circle.
const adaptiveScale = 0.53
png('mobile/assets/adaptive-background.png', 1024, { layer: 'background' })
png('mobile/assets/adaptive-icon.png', 1024, { layer: 'foreground', scale: adaptiveScale })
png('mobile/assets/adaptive-monochrome.png', 1024, { ink: '#fff', scale: adaptiveScale })
