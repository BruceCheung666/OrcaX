import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Animated, Easing, ScrollView, View, processColor } from 'react-native'

export { Easing }
export const ReduceMotion = { Never: 'never' }
export const runOnJS = (fn) => fn
export const cubicBezier = Easing.bezier
export const css = { keyframes: (frames) => frames }
export const useAnimatedRef = () => useRef(null)
export const useAnimatedScrollHandler = (handle) => (event) => handle(event.nativeEvent)
export const withTiming = (toValue, options, complete) => ({
  animate: Animated.timing,
  toValue,
  options,
  complete
})
export const withSpring = (toValue, options, complete) => ({
  animate: Animated.spring,
  toValue,
  options,
  complete
})
export const cancelAnimation = (shared) => shared.stop()
export const interpolate = (value, [a, b], [start, end]) =>
  start + ((end - start) * (value - a)) / (b - a)
export function interpolateColor(value, range, [from, to]) {
  const progress = Math.min(1, Math.max(0, interpolate(value, range, [0, 1])))
  if (progress === 0 || progress === 1) {
    return progress === 0 ? from : to
  }
  const start = processColor(from)
  const end = processColor(to)
  const channel = (shift) =>
    Math.round(interpolate(progress, [0, 1], [(start >>> shift) & 255, (end >>> shift) & 255]))
  return `rgba(${channel(16)}, ${channel(8)}, ${channel(0)}, ${channel(24) / 255})`
}

// Home uses numeric shared values for its sheets, swipe rows, meters and badges.
let observing
function sharedValue(initial) {
  let current = initial
  let driver
  const listeners = new Set()
  function publish(value) {
    if (Object.is(current, value)) {
      return
    }
    current = value
    for (const notify of listeners) {
      notify()
    }
  }
  function stop() {
    driver?.stopAnimation()
    driver?.removeAllListeners()
    driver = undefined
  }
  function set(next) {
    stop()
    if (!next?.animate) {
      publish(next)
      return
    }
    const { animate, options, toValue, complete } = next
    const value = new Animated.Value(current)
    driver = value
    value.addListener((event) => publish(event.value))
    animate(value, { ...options, toValue, useNativeDriver: false }).start(({ finished }) => {
      if (driver === value) {
        driver = undefined
        value.removeAllListeners()
        if (finished) {
          publish(toValue)
        }
      }
      complete?.(finished)
    })
  }
  function get() {
    observing?.add(listeners)
    return current
  }
  return {
    get value() {
      return get()
    },
    set value(next) {
      set(next)
    },
    get,
    set,
    stop
  }
}

export function useSharedValue(initial) {
  const [shared] = useState(() => sharedValue(initial))
  useEffect(() => shared.stop, [shared])
  return shared
}

export const useAnimatedStyle = (read) => read

// Subscribe the animated view only, so an animation never rerenders the list that owns it.
function readStyles(style, state) {
  if (Array.isArray(style)) {
    return style.map((part) => readStyles(part, state))
  }
  if (style?.animationName) {
    state.loop = style
    return null
  }
  if (typeof style !== 'function') {
    return style
  }
  const previous = observing
  observing = state.dependencies
  try {
    return style()
  } finally {
    observing = previous
  }
}

// The shared spinner and loading placeholders use two-keyframe loops.
function useLoopStyle(loop) {
  const progress = useMemo(() => loop && new Animated.Value(0), [loop])
  useEffect(() => {
    if (!loop) {
      return
    }
    const timing = (toValue) =>
      Animated.timing(progress, {
        toValue,
        duration: loop.animationDuration,
        easing:
          loop.animationTimingFunction === 'linear' ? Easing.linear : loop.animationTimingFunction,
        isInteraction: false,
        useNativeDriver: false
      })
    const animation = Animated.loop(
      loop.animationDirection === 'alternate'
        ? Animated.sequence([timing(1), timing(0)])
        : timing(1)
    )
    animation.start()
    return () => animation.stop()
  }, [loop, progress])
  if (!loop) {
    return
  }
  const { from, to } = loop.animationName
  const range = (start, end) =>
    progress.interpolate({ inputRange: [0, 1], outputRange: [start, end] })
  return from.transform
    ? { transform: [{ rotate: range(from.transform[0].rotate, to.transform[0].rotate) }] }
    : { opacity: range(from.opacity, to.opacity) }
}

export const FadeIn = {
  duration(duration) {
    return {
      config: { duration },
      easing(easing) {
        this.config.easing = easing
        return this
      },
      reduceMotion() {
        return this
      }
    }
  }
}

function MotionView({ style, entering, layout: _layout, ...props }) {
  const [entry] = useState(() => entering)
  const [fade] = useState(() => entry && new Animated.Value(0))
  useEffect(() => {
    if (!fade) {
      return undefined
    }
    const animation = Animated.timing(fade, { ...entry.config, toValue: 1, useNativeDriver: false })
    animation.start()
    return () => animation.stop()
  }, [entry, fade])
  const [, notify] = useReducer((n) => n + 1, 0)
  const dependencies = new Set()
  const state = { dependencies }
  const resolved = readStyles(style, state)
  const loopStyle = useLoopStyle(state.loop)
  useLayoutEffect(() => {
    for (const listeners of dependencies) {
      listeners.add(notify)
    }
    return () => {
      for (const listeners of dependencies) {
        listeners.delete(notify)
      }
    }
  })
  return fade || loopStyle ? (
    <Animated.View {...props} style={[resolved, fade && { opacity: fade }, loopStyle]} />
  ) : (
    <View {...props} style={resolved} />
  )
}

export default { View: MotionView, ScrollView }
