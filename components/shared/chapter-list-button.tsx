'use client'

import { useId, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { List } from 'lucide-react'

type Chapter = { id: string; number: number; title: string }

const LIST_MAX_HEIGHT = 480
const LIST_MIN_HEIGHT = 180
const SPACE_FOR_HEADER = 96

// "Chapter 1 of 2" at the end of a chapter. Opens a list of every chapter above the button,
// counting upwards: chapter 1 is at the bottom, next to the button.
export function ChapterListButton({
  workId,
  chapters,
  currentChapterId,
}: {
  workId: string
  chapters: Chapter[]
  currentChapterId: string
}) {
  const [open, setOpen] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const listId = useId()

  const orderedChapters = [...chapters].sort((first, second) => second.number - first.number)
  const position = chapters.length - orderedChapters.findIndex((chapter) => chapter.id === currentChapterId)

  useLayoutEffect(() => {
    if (!open) return

    // Fit the list between the page header and the button
    if (list.current && button.current) {
      const spaceAbove = button.current.getBoundingClientRect().top - SPACE_FOR_HEADER
      list.current.style.maxHeight = `${Math.max(LIST_MIN_HEIGHT, Math.min(LIST_MAX_HEIGHT, spaceAbove))}px`
    }

    // In a long list, start at the open chapter. Scrolls the list only, never the page.
    const current = list.current?.querySelector<HTMLElement>('[aria-current="page"]')
    if (list.current && current) {
      list.current.scrollTop = current.offsetTop - (list.current.clientHeight - current.offsetHeight) / 2
    }

    const closeFromOutside = (event: PointerEvent | FocusEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false)
    }
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', closeFromOutside)
    document.addEventListener('focusin', closeFromOutside)
    document.addEventListener('keydown', closeWithEscape)
    return () => {
      document.removeEventListener('pointerdown', closeFromOutside)
      document.removeEventListener('focusin', closeFromOutside)
      document.removeEventListener('keydown', closeWithEscape)
    }
  }, [open])

  return (
    <div ref={container} className="chapter-list">
      <button
        ref={button}
        type="button"
        className="chapter-list-button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((current) => !current)}
      >
        <List aria-hidden="true" />
        <span className="chapter-list-label">Chapter {position} of {chapters.length}</span>
        <span className="chapter-list-label-short" aria-hidden="true">{position} / {chapters.length}</span>
      </button>
      {open && (
        <ol ref={list} id={listId} aria-label="Chapters" className="chapter-list-box">
          {orderedChapters.map((chapter) => {
            const isCurrent = chapter.id === currentChapterId
            return (
              <li key={chapter.id}>
                <Link
                  href={`/works/${workId}?chapter=${chapter.number}`}
                  aria-current={isCurrent ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                >
                  <span className="chapter-list-number">Chapter {chapter.number}</span>
                  {chapter.title.trim().toLowerCase() !== `chapter ${chapter.number}` && (
                    <span className="chapter-list-title">{chapter.title}</span>
                  )}
                </Link>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
