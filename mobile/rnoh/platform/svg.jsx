import { Children, Fragment, isValidElement, useEffect, useState } from 'react'
import { Image, PixelRatio, View } from 'react-native'
import { shell } from '../crypto'

// Only the static primitives used by Lucide and the shared Home glyphs.
export const Path = 'path',
  G = 'g',
  Defs = 'defs',
  Mask = 'mask',
  Rect = 'rect',
  Circle = 'circle',
  Ellipse = 'ellipse',
  Line = 'line',
  Polyline = 'polyline',
  Polygon = 'polygon',
  LinearGradient = 'linearGradient',
  Stop = 'stop'
const tags = new Set([
  Path,
  G,
  Defs,
  Mask,
  Rect,
  Circle,
  Ellipse,
  Line,
  Polyline,
  Polygon,
  LinearGradient,
  Stop
])
const attributes = new Set([
  'id',
  'mask',
  'maskUnits',
  'viewBox',
  'preserveAspectRatio',
  'd',
  'x',
  'y',
  'width',
  'height',
  'x1',
  'x2',
  'y1',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'points',
  'stroke',
  'strokeWidth',
  'strokeLinecap',
  'strokeLinejoin',
  'strokeDasharray',
  'strokeDashoffset',
  'strokeOpacity',
  'fill',
  'fillRule',
  'fillOpacity',
  'clipRule',
  'color',
  'opacity',
  'transform',
  'gradientUnits',
  'gradientTransform',
  'offset',
  'stopColor',
  'stopOpacity'
])
function serialize(tag, props) {
  let xml = tag === 'svg' ? '<svg xmlns="http://www.w3.org/2000/svg"' : '<' + tag
  for (const [key, value] of Object.entries(props)) {
    if (!attributes.has(key) || value == null || !/^[\x20-\x7e]+$/.test(String(value))) {
      continue
    }
    const name = /^(fill|stroke|clip|stop)[A-Z]/.test(key)
      ? key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
      : key
    const escaped = String(value)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
    xml += ' ' + name + '="' + escaped + '"'
  }
  if (!props.children) {
    return xml + '/>'
  }
  xml += '>'
  function append(child) {
    if (!isValidElement(child)) {
      return
    }
    if (child.type === Fragment) {
      Children.forEach(child.props.children, append)
    } else if (tags.has(child.type)) {
      xml += serialize(child.type, child.props)
    }
  }
  Children.forEach(props.children, append)
  return xml + '</' + tag + '>'
}
const icons = new Map()
function icon(xml) {
  let entry = icons.get(xml)
  if (!entry) {
    if (icons.size >= 256) {
      icons.delete(icons.keys().next().value)
    }
    entry = {}
    entry.loading = shell
      .icon(xml)
      .then((uri) => {
        entry.source = { uri }
        return entry.source
      })
      .catch(() => {
        icons.delete(xml)
        console.warn('Unable to render a Home icon')
      })
    icons.set(xml, entry)
  }
  return entry.loading
}
export function Svg({ style, width, height, ...props }) {
  const xml = serialize('svg', {
    ...props,
    width: width === '100%' ? 1 : PixelRatio.getPixelSizeForLayoutSize(width),
    height: props.viewBox ? PixelRatio.getPixelSizeForLayoutSize(height) : height
  })
  const [source, setSource] = useState(() => icons.get(xml)?.source)
  useEffect(() => {
    let live = true
    void icon(xml).then((next) => {
      if (live) {
        setSource(next)
      }
    })
    return () => {
      live = false
    }
  }, [xml])
  const size = [{ width, height }, style]
  return source ? (
    <Image accessible={false} resizeMode="stretch" source={source} style={size} />
  ) : (
    <View style={size} />
  )
}
export default Svg
