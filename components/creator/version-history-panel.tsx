'use client'

import { useEffect, useState, type KeyboardEvent, type Ref } from 'react'
import { Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SunOrMoon } from '@/components/shared/sun-or-moon'
import { diffChapter } from '@/lib/chapter-diff'
import type { ChapterVersion, ChapterVersionSource } from '@/lib/version-store'

export const VERSION_PANEL_ID = 'version-history-panel'

export const SOURCE_LABELS: Record<ChapterVersionSource, string> = {
  autosave: 'Autosave',
  draft: 'Saved draft',
  publish: 'Published',
  restore: 'Restored',
  manual: 'Saved as a version',
}

/** "Today, 02:41 PM", "Yesterday, 09:05 AM" or "Dec 12, 02:41 PM" */
export function formatVersionTime(time: number, now = Date.now()) {
  const date = new Date(time)
  const clock = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const startOfToday = new Date(now)
  startOfToday.setHours(0, 0, 0, 0)
  const day = time >= startOfToday.getTime()
    ? 'Today'
    : time >= startOfToday.getTime() - 86_400_000
      ? 'Yesterday'
      : date.toLocaleDateString([], { month: 'short', day: 'numeric' })
  return `${day}, ${clock}`
}

type Counts = { added: number; removed: number }
type Text = { title: string; content: string }

const EMPTY: Text = { title: '', content: '' }

/**
 * Word counts of each row against the version before it, computed one row per task
 * so a long list never blocks typing.
 */
function useRowCounts(versions: ChapterVersion[], current: Text) {
  const [counts, setCounts] = useState<Record<string, Counts>>({})
  const { title: currentTitle, content: currentContent } = current

  useEffect(() => {
    const rows: { key: string; older: Text; newer: Text }[] = [
      { key: 'current', older: versions[0] ?? EMPTY, newer: { title: currentTitle, content: currentContent } },
      ...versions.map((version, index) => ({ key: version.id, older: versions[index + 1] ?? EMPTY, newer: version })),
    ]
    let cancelled = false
    let next = 0
    let timer = 0
    const step = () => {
      if (cancelled || next >= rows.length) return
      const row = rows[next]
      next += 1
      const diff = diffChapter(row.older, row.newer)
      setCounts((existing) => ({ ...existing, [row.key]: { added: diff.addedWords, removed: diff.removedWords } }))
      timer = window.setTimeout(step, 0)
    }
    // Waits a moment, so typing in the editor does not recount on every key
    timer = window.setTimeout(step, 300)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [versions, currentTitle, currentContent])

  return counts
}

function CountText({ counts }: { counts?: Counts }) {
  if (!counts) return <span className="version-row-counts" />
  return (
    <span className="version-row-counts">
      <span className="version-count-added">+{counts.added.toLocaleString()}</span>
      {' '}
      <span className="version-count-removed">−{counts.removed.toLocaleString()}</span>
    </span>
  )
}

export function VersionHistoryPanel({
  chapterNumber,
  synced,
  versions,
  current,
  selectedId,
  onSelect,
  onClose,
  onRestore,
  onSaveCurrent,
  onDelete,
  onDeleteAll,
  busy,
  closeRef,
  sheet = false,
  onKeyDown,
}: {
  chapterNumber: number
  /** Versions of saved chapters sync to the author's account */
  synced: boolean
  versions: ChapterVersion[]
  current: Text
  selectedId: string | null
  onSelect: (id: string) => void
  onClose: () => void
  onRestore: () => void
  onSaveCurrent: () => void
  /** Asks to delete one version */
  onDelete: (id: string) => void
  /** Asks to delete every version of this chapter */
  onDeleteAll: () => void
  busy: boolean
  closeRef?: Ref<HTMLButtonElement>
  /** On phones the panel is a bottom sheet dialog */
  sheet?: boolean
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void
}) {
  const counts = useRowCounts(versions, current)

  return (
    <aside
      id={VERSION_PANEL_ID}
      className={`version-panel ${sheet ? 'version-panel-sheet' : ''}`}
      role={sheet ? 'dialog' : undefined}
      aria-modal={sheet ? true : undefined}
      aria-labelledby="version-history-title"
      onKeyDown={onKeyDown}
    >
      {sheet && <span aria-hidden="true" className="editor-sheet-handle version-panel-handle" />}
      <div className="version-panel-head">
        <div className="min-w-0">
          <h2 id="version-history-title" className="sun-eyebrow"><SunOrMoon />Version history</h2>
          <p className="version-panel-sub">Chapter {chapterNumber} · {synced ? 'synced to your account' : 'saved on this device'}</p>
        </div>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Close version history" className="round-btn">
          <X aria-hidden="true" />
        </button>
      </div>

      <ol className="version-list">
        <li>
          <div className="version-row version-row-current">
            <span aria-hidden="true" className="version-dot" />
            <span className="version-row-time">Current draft</span>
            <CountText counts={counts.current} />
          </div>
        </li>
        {versions.map((version) => (
          <li key={version.id} className="version-item">
            <button
              type="button"
              aria-pressed={selectedId === version.id}
              onClick={() => onSelect(version.id)}
              className="version-row"
            >
              <span aria-hidden="true" className="version-dot" />
              <span className="version-row-time">{formatVersionTime(version.createdAt)}</span>
              <span className="version-row-source">{SOURCE_LABELS[version.source]}</span>
              <CountText counts={counts[version.id]} />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onDelete(version.id)}
              aria-label={`Delete version from ${formatVersionTime(version.createdAt)}`}
              className="version-delete"
            >
              <Trash2 aria-hidden="true" />
            </button>
          </li>
        ))}
      </ol>
      {!versions.length && <p className="version-empty">No versions yet. Save a draft to create one.</p>}

      <div className="version-panel-foot">
        <Button type="button" disabled={!selectedId || busy} onClick={onRestore} className="studio-btn studio-btn-primary flow-btn">
          Restore this version
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onSaveCurrent} className="studio-btn studio-btn-outline flow-btn">
          Save current as a version
        </Button>
        <p className="version-panel-help">Restoring keeps your current draft as a new version first, so nothing is lost.</p>
        {versions.length > 0 && (
          <button type="button" disabled={busy} onClick={onDeleteAll} className="version-delete-all">
            <Trash2 aria-hidden="true" /> Delete all versions
          </button>
        )}
      </div>
    </aside>
  )
}

