import { cloneElement, useMemo } from 'react'
import { View } from 'react-native'

export const GestureHandlerRootView = View
export const Gesture = {
  Native: () => null,
  Pan() {
    return {
      enabled(value) {
        this.disabled = !value
        return this
      },
      activeOffsetX(range) {
        this.horizontal = range
        return this
      },
      activeOffsetY(range) {
        this.vertical = range
        return this
      },
      failOffsetY(range) {
        this.limit = range
        return this
      },
      simultaneousWithExternalGesture() {
        return this
      },
      onBegin(callback) {
        this.begin = callback
        return this
      },
      onUpdate(callback) {
        this.update = callback
        return this
      },
      onEnd(callback) {
        this.end = callback
        return this
      }
    }
  }
}
function outside(value, range) {
  return range && (value < range[0] || value > range[1])
}

// RNOH can coalesce the whole drag into the last touch, especially inside a Modal.
function panHandlers(gesture) {
  if (!gesture || gesture.disabled) {
    return null
  }
  let start, previous
  let active = false
  let velocityX = 0,
    velocityY = 0

  function shouldStart({ pageX, pageY }) {
    if (!start) {
      return false
    }
    const dx = pageX - start.pageX,
      dy = pageY - start.pageY
    if (gesture.horizontal) {
      return !outside(dy, gesture.limit) && outside(dx, gesture.horizontal)
    }
    return dy > Math.abs(dx) && outside(dy, gesture.vertical)
  }
  function move({ nativeEvent: point }) {
    if (!start || point.identifier !== start.identifier) {
      return
    }
    if (!active) {
      if (!shouldStart(point)) {
        return
      }
      active = true
      gesture.begin()
      gesture.update({ translationX: 0, translationY: 0 })
    }
    const elapsed = point.timestamp - previous.timestamp
    if (
      elapsed > 0 &&
      (point.pageX !== previous.pageX || point.pageY !== previous.pageY || elapsed > 50)
    ) {
      velocityX = ((point.pageX - previous.pageX) * 1000) / elapsed
      velocityY = ((point.pageY - previous.pageY) * 1000) / elapsed
    }
    previous = point
    gesture.update({
      translationX: point.pageX - start.pageX,
      translationY: point.pageY - start.pageY
    })
  }
  function finish() {
    if (active) {
      gesture.end({ velocityX, velocityY })
    }
    active = false
    start = previous = undefined
    velocityX = velocityY = 0
  }
  return {
    onTouchStart({ nativeEvent }) {
      if (nativeEvent.touches.length === 1) {
        start = previous = nativeEvent
      } else {
        finish()
      }
    },
    onMoveShouldSetResponderCapture: ({ nativeEvent }) => active || shouldStart(nativeEvent),
    onTouchMove: move,
    onTouchEnd(event) {
      move(event)
      finish()
    },
    onTouchCancel: finish
  }
}

export function GestureDetector({ gesture, children }) {
  const handlers = useMemo(() => panHandlers(gesture), [gesture])
  return handlers ? cloneElement(children, { collapsable: false, ...handlers }) : children
}
