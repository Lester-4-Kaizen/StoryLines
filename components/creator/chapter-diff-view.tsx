'use client'

import { useEffect, useState } from 'react'
import { diffChapterInChunks, type ChapterDiff, type DiffBlock, type DiffPart } from '@/lib/chapter-diff'

export type DiffMode = 'inline' | 'split'

type Text = { title: string; content: string }

/** One token of the diff, as text only */
function Part({ part }: { part: DiffPart }) {
  if (part.kind === 'added') return <ins>{part.text}</ins>
  if (part.kind === 'removed') return <del>{part.text}</del>
  return <>{part.text}</>
}

function Block({ block, side, heading = false }: { block: DiffBlock; side?: 'old' | 'new'; heading?: boolean }) {
  // Side by side: the old column hides additions, the new column hides removals
  const parts = block.parts.filter((part) => (side === 'old' ? part.kind !== 'added' : side === 'new' ? part.kind !== 'removed' : true))
  if (side && !parts.length) return null
  const Tag = heading ? 'h2' : 'p'
  return (
    <Tag className={`version-diff-block is-${block.kind} ${heading ? 'version-diff-title' : ''}`}>
      {parts.map((part, index) => <Part key={index} part={part} />)}
    </Tag>
  )
}

/**
 * Read-only comparison of a saved version (old) with the current draft (new).
 * Long chapters are diffed in slices; a skeleton shows if that takes over 50ms.
 * Give it a `key` per compared pair, so a new pair starts fresh.
 */
export function ChapterDiffView({
  oldVersion,
  newVersion,
  versionLabel,
  mode,
  onModeChange,
}: {
  oldVersion: Text
  newVersion: Text
  versionLabel: string
  mode: DiffMode
  /** Left out on phones, which always show the inline diff */
  onModeChange?: (mode: DiffMode) => void
}) {
  const [diff, setDiff] = useState<ChapterDiff | null>(null)
  const [slow, setSlow] = useState(false)
  // The texts themselves, so a parent re-render with equal text does not restart the diff
  const { title: oldTitle, content: oldContent } = oldVersion
  const { title: newTitle, content: newContent } = newVersion

  useEffect(() => {
    const slowTimer = window.setTimeout(() => setSlow(true), 50)
    const cancel = diffChapterInChunks({ title: oldTitle, content: oldContent }, { title: newTitle, content: newContent }, (result) => {
      window.clearTimeout(slowTimer)
      setDiff(result)
    })
    return () => {
      cancel()
      window.clearTimeout(slowTimer)
    }
  }, [oldTitle, oldContent, newTitle, newContent])

  return (
    <section className="version-diff" aria-label={`Comparing ${versionLabel} with the current draft`}>
      <header className="version-diff-head">
        <p className="version-diff-eyebrow">Comparing · {versionLabel} → Current draft</p>
        <div className="version-diff-tools">
          {onModeChange && (
            <div className="editor-segments version-diff-modes" role="group" aria-label="Diff layout">
              <button type="button" aria-pressed={mode === 'inline'} onClick={() => onModeChange('inline')}>Inline</button>
              <button type="button" aria-pressed={mode === 'split'} onClick={() => onModeChange('split')}>Side by side</button>
            </div>
          )}
          {diff && (
            <p className="version-diff-chips">
              <span className="version-chip version-chip-added">+{diff.addedWords.toLocaleString()} added</span>
              <span className="version-chip version-chip-removed">−{diff.removedWords.toLocaleString()} removed</span>
            </p>
          )}
        </div>
      </header>

      {!diff ? (
        slow && (
          <div className="version-diff-skeleton" aria-busy="true" aria-label="Comparing versions">
            {[80, 95, 60, 90].map((width) => <span key={width} style={{ width: `${width}%` }} />)}
          </div>
        )
      ) : mode === 'split' && onModeChange ? (
        <div className="version-diff-split">
          <div className="version-diff-column">
            <p className="version-diff-column-label">{versionLabel}</p>
            <Block block={diff.title} side="old" heading />
            {diff.blocks.map((block, index) => <Block key={index} block={block} side="old" />)}
          </div>
          <div className="version-diff-column">
            <p className="version-diff-column-label">Current draft</p>
            <Block block={diff.title} side="new" heading />
            {diff.blocks.map((block, index) => <Block key={index} block={block} side="new" />)}
          </div>
        </div>
      ) : (
        <div className="version-diff-inline">
          <Block block={diff.title} heading />
          {diff.blocks.map((block, index) => <Block key={index} block={block} />)}
        </div>
      )}
    </section>
  )
}
