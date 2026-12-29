import { useRef, useState } from 'react'
import { View } from 'react-native'
import { GripVertical } from 'lucide-react-native'
import {
  dragReorderLayout,
  dragReorderPositionsFromKeys,
  dragReorderTarget,
  moveDragReorderKey,
  orderedKeysFromDragReorderPositions
} from '../../src/components/reorder/drag-reorder-positions'
import { useMobileTranslation } from '../../src/i18n/use-mobile-translation'
import { spacing } from '../../src/theme/mobile-theme'
import { useMobileColors } from '../../src/theme/use-mobile-color-scheme'

const canMoveAnyItem = () => true

// Home uses RN responders on Harmony, where Reanimated worklets are unavailable.
export function DragReorderList({
  items,
  itemKey,
  canMove = canMoveAnyItem,
  renderRow,
  onDragActiveChange,
  onDragOrderChange,
  onReorder
}) {
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const sizes = useRef({})
  const drag = useRef(null)
  const [preview, setPreview] = useState(null)
  const byKey = new Map(items.map((item) => [itemKey(item), item]))
  const keys = items.map(itemKey)
  const fixed = items.filter((item) => !canMove(item)).map(itemKey)
  const positions = dragReorderPositionsFromKeys(keys)
  const move = (key, index) =>
    orderedKeysFromDragReorderPositions(moveDragReorderKey(positions, key, index, fixed))

  function update(pageY) {
    const active = drag.current
    if (!active) {
      return
    }
    const { key, layout, start } = active
    const top = layout.tops[key] + pageY - start
    const target = dragReorderTarget(positions, sizes.current, layout, key, top, fixed)
    if (target !== active.target) {
      active.target = target
      active.order = move(key, target)
      setPreview(active.order)
      onDragOrderChange?.(active.order)
    }
  }

  function finish(commit) {
    const active = drag.current
    drag.current = null
    setPreview(null)
    onDragActiveChange?.(false)
    if (commit && active?.order && active.target !== positions[active.key]) {
      onReorder(active.order)
    }
  }

  return (preview ?? keys).map((key) => {
    const item = byKey.get(key)
    return (
      <View
        key={key}
        onLayout={({ nativeEvent }) => {
          sizes.current[key] = nativeEvent.layout.height
        }}
        style={{ flexDirection: 'row', alignItems: 'center' }}
      >
        <View style={{ flex: 1 }}>{renderRow(item)}</View>
        {canMove(item) ? (
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel={t('components.dragReorderRow.dragToReorder', 'Drag to reorder')}
            accessibilityActions={[
              { name: 'moveUp', label: t('components.dragReorderRow.moveUp', 'Move up') },
              { name: 'moveDown', label: t('components.dragReorderRow.moveDown', 'Move down') }
            ]}
            onAccessibilityAction={({ nativeEvent }) => {
              const movable = keys.filter((id) => !fixed.includes(id))
              const offset = nativeEvent.actionName === 'moveUp' ? -1 : 1
              const next = movable[movable.indexOf(key) + offset]
              if (next) {
                onReorder(move(key, positions[next]))
              }
            }}
            onStartShouldSetResponder={() => keys.every((id) => sizes.current[id] > 0)}
            onResponderGrant={({ nativeEvent }) => {
              drag.current = {
                key,
                start: nativeEvent.pageY,
                layout: dragReorderLayout(positions, sizes.current),
                target: positions[key]
              }
              onDragActiveChange?.(true)
            }}
            onResponderMove={({ nativeEvent }) => update(nativeEvent.pageY)}
            onResponderRelease={({ nativeEvent }) => {
              update(nativeEvent.pageY)
              finish(true)
            }}
            onResponderTerminate={() => finish(false)}
            onResponderTerminationRequest={() => false}
            style={{
              alignSelf: 'stretch',
              justifyContent: 'center',
              paddingHorizontal: spacing.md
            }}
          >
            <GripVertical size={18} color={colors.textMuted} />
          </View>
        ) : null}
      </View>
    )
  })
}
