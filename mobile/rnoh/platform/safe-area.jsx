import { createContext, useContext, useMemo } from 'react'
import { View, useWindowDimensions } from 'react-native'

export const SafeAreaInsetsContext = createContext(null)
export const SafeAreaFrameContext = createContext(null)
export const useSafeAreaInsets = () => useContext(SafeAreaInsetsContext)
export const useSafeAreaFrame = () => useContext(SafeAreaFrameContext)
const allEdges = ['top', 'bottom', 'left', 'right']

export function SafeAreaProvider({ insets, children }) {
  const { width, height } = useWindowDimensions()
  const frame = useMemo(() => ({ x: 0, y: 0, width, height }), [width, height])
  if (!insets) {
    return children
  }
  return (
    <SafeAreaFrameContext value={frame}>
      <SafeAreaInsetsContext value={insets}>{children}</SafeAreaInsetsContext>
    </SafeAreaFrameContext>
  )
}

export function SafeAreaView({ edges = allEdges, style, ...props }) {
  const insets = useSafeAreaInsets()
  return (
    <View
      {...props}
      style={[
        style,
        {
          paddingTop: edges.includes('top') ? insets.top : 0,
          paddingBottom: edges.includes('bottom') ? insets.bottom : 0,
          paddingLeft: edges.includes('left') ? insets.left : 0,
          paddingRight: edges.includes('right') ? insets.right : 0
        }
      ]}
    />
  )
}
