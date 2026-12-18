'use client'

import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'

const MOVE_MS = 220
const EASE = 'cubic-bezier(.2, .8, .2, 1)'

type DragState = {
  from: number
  over: number
  offset: number
  startY: number
  rects: { top: number; height: number }[]
  gap: number
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * A vertical list the person can reorder by dragging a handle (mouse, pen or touch)
 * or with the arrow keys on that handle.
 *
 * While dragging, the picked-up row follows the pointer and the rows it passes slide
 * out of its way. When the order changes, every row glides from where it was drawn
 * to its new place (the "FLIP" technique), so a drop, an arrow-key move and a move
 * that comes back from the server all animate the same way.
 */
export function useSortableList({
  keys,
  onMove,
  disabled = false,
}: {
  /** One stable key per row, in the order shown */
  keys: string[]
  onMove: (fromIndex: number, toIndex: number) => void
  disabled?: boolean
}) {
  const elements = useRef(new Map<string, HTMLElement>())
  const snapshot = useRef<Map<string, number> | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)

  const itemRef = useCallback((key: string) => (element: HTMLElement | null) => {
    if (element) elements.current.set(key, element)
    else elements.current.delete(key)
  }, [])

  // Remember where each row is drawn right now, transforms included.
  const takeSnapshot = () => {
    const tops = new Map<string, number>()
    for (const [key, element] of elements.current) tops.set(key, element.getBoundingClientRect().top)
    snapshot.current = tops
  }

  const move = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= keys.length) return
    takeSnapshot()
    onMove(fromIndex, toIndex)
  }

  const orderSignature = keys.join('|')
  useLayoutEffect(() => {
    const before = snapshot.current
    if (!before) return
    snapshot.current = null
    if (prefersReducedMotion()) return
    for (const [key, element] of elements.current) {
      const previousTop = before.get(key)
      if (previousTop === undefined) continue
      const delta = previousTop - element.getBoundingClientRect().top
      if (Math.abs(delta) < 1) continue
      element.animate(
        [{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }],
        { duration: MOVE_MS, easing: EASE },
      )
    }
  }, [orderSignature])

  const endDrag = (commit: boolean) => {
    if (!drag) return
    if (commit && drag.over !== drag.from) {
      takeSnapshot()
      setDrag(null)
      onMove(drag.from, drag.over)
    } else {
      setDrag(null)
    }
  }

  const handleProps = (index: number) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (disabled || event.button !== 0) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      const rects = keys.map((key) => {
        const rect = elements.current.get(key)?.getBoundingClientRect()
        return { top: rect?.top ?? 0, height: rect?.height ?? 0 }
      })
      const gap = rects.length > 1 ? Math.max(0, rects[1].top - rects[0].top - rects[0].height) : 0
      setDrag({ from: index, over: index, offset: 0, startY: event.clientY, rects, gap })
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (!drag || drag.from !== index) return
      const first = drag.rects[0]
      const last = drag.rects[drag.rects.length - 1]
      const own = drag.rects[drag.from]
      // Keep the row within the list.
      const offset = Math.min(
        Math.max(event.clientY - drag.startY, first.top - own.top),
        last.top + last.height - own.top - own.height,
      )
      const middle = own.top + own.height / 2 + offset
      let over = drag.from
      drag.rects.forEach((rect, rectIndex) => {
        const rectMiddle = rect.top + rect.height / 2
        if (rectIndex > drag.from && middle > rectMiddle) over = Math.max(over, rectIndex)
        if (rectIndex < drag.from && middle < rectMiddle) over = Math.min(over, rectIndex)
      })
      setDrag({ ...drag, offset, over })
    },
    onPointerUp: () => endDrag(true),
    onPointerCancel: () => endDrag(false),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (disabled) return
      if (event.key === 'ArrowUp' && index > 0) {
        event.preventDefault()
        move(index, index - 1)
      } else if (event.key === 'ArrowDown' && index < keys.length - 1) {
        event.preventDefault()
        move(index, index + 1)
      } else if (event.key === 'Escape' && drag) {
        endDrag(false)
      }
    },
  })

  const itemStyle = (index: number): CSSProperties | undefined => {
    if (!drag) return undefined
    if (index === drag.from) {
      return { transform: `translateY(${drag.offset}px)`, transition: 'none', position: 'relative', zIndex: 2 }
    }
    const shift = drag.rects[drag.from].height + drag.gap
    const movesUp = drag.from < drag.over && index > drag.from && index <= drag.over
    const movesDown = drag.over < drag.from && index >= drag.over && index < drag.from
    return {
      transform: movesUp ? `translateY(${-shift}px)` : movesDown ? `translateY(${shift}px)` : undefined,
      transition: prefersReducedMotion() ? 'none' : `transform ${MOVE_MS}ms ${EASE}`,
    }
  }

  return {
    itemRef,
    itemStyle,
    handleProps,
    /** Moves a row with the same glide, for buttons outside the handle */
    move,
    draggingIndex: drag?.from ?? null,
  }
}
