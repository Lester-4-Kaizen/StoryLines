'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import {
  ALargeSmall,
  AlignCenter,
  AlignLeft,
  ArrowLeft,
  Check,
  ChevronDown,
  Clock,
  Eye,
  FileText,
  Focus,
  History,
  GripVertical,
  ImagePlus,
  Italic,
  LoaderCircle,
  Maximize2,
  Link2,
  List,
  ListOrdered,
  PanelLeft,
  Plus,
  Quote,
  Redo2,
  Save,
  Underline,
  Undo2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CoverImageField } from '@/components/shared/cover-image-field'
import { FieldSelect } from '@/components/shared/field-select'
import { InabelPattern } from '@/components/shared/inabel-pattern'
import { SunOrMoon } from '@/components/shared/sun-or-moon'
import { Panel } from '@/components/shared/panel'
import { useSortableList } from '@/components/shared/use-sortable-list'
import { WorkMoodSelector } from '@/components/shared/work-mood-selector'
import { useAppState } from '@/lib/app-state'
import { deleteCreatorCoverByUrl, uploadCreatorCover } from '@/lib/creator-image-upload'
import { fetchChapterIds, isChapterScheduled, useWorks } from '@/lib/works-store'
import { versionStore, type ChapterVersion, type ChapterVersionSource } from '@/lib/version-store'
import '@/lib/version-store-remote'
import { ChapterDiffView, type DiffMode } from '@/components/creator/chapter-diff-view'
import { formatVersionTime, VERSION_PANEL_ID, VersionHistoryPanel } from '@/components/creator/version-history-panel'
import { normalizeWorkLanguage, WORK_GENRES, WORK_LANGUAGES } from '@/lib/work-taxonomy'
import type { Route, Work } from '@/lib/types'

type EditorChapter = {
  number: number
  title: string
  body: string
  authorNote: string
  headerImageUrl?: string
  publishAt?: string
  /** The saved row's id, so a moved chapter keeps its comments and progress */
  id?: string
  /** Stable key for the list while chapters are added and moved */
  clientKey?: string
}
type EditorDraft = {
  title: string
  blurb: string
  genre: string
  language: string
  rating: string
  status: Work['status']
  coverImageUrl: string
  contentWarnings: string[]
  moods: string[]
  chapters: EditorChapter[]
  selectedChapter: number
}
type StyleSettings = {
  font: 'serif' | 'sans' | 'dyslexic' | 'mono'
  textSize: number
  spacing: 'snug' | 'relaxed' | 'airy'
  width: 'narrow' | 'medium' | 'wide'
  alignment: 'left' | 'center'
  theme: 'paper' | 'sepia' | 'night' | 'contrast'
  focus: boolean
  typewriter: boolean
  autosave: boolean
}

const WARNINGS = ['Violence', 'Mature themes', 'Strong language', 'Grief', 'Self-harm']
const STYLES_STORAGE_KEY = 'storylines-editor-style'

// Read outside the component, so the React Compiler lint does not treat the
// scheduling checks (which only run on a click) as work done while rendering.
function currentTime() {
  return Date.now()
}

function newChapterKey() {
  return `chapter-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`
}

function chapterKey(chapter: EditorChapter) {
  return chapter.id ?? chapter.clientKey ?? `chapter-number-${chapter.number}`
}

function renderInline(text: string): ReactNode[] {
  const tokens = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)|\*\*(.+?)\*\*|\*(.+?)\*|<u>(.+?)<\/u>|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g
  const nodes: ReactNode[] = []
  let offset = 0
  let index = 0

  for (const match of text.matchAll(tokens)) {
    const position = match.index ?? 0
    if (position > offset) nodes.push(text.slice(offset, position))
    if (match[1] !== undefined) {
      nodes.push(<a key={index++} href={match[2]} target="_blank" rel="noreferrer" className="underline">Image: {match[1] || 'open image'}</a>)
    } else if (match[3] !== undefined) {
      nodes.push(<strong key={index++}>{match[3]}</strong>)
    } else if (match[4] !== undefined) {
      nodes.push(<em key={index++}>{match[4]}</em>)
    } else if (match[5] !== undefined) {
      nodes.push(<u key={index++}>{match[5]}</u>)
    } else if (match[6] !== undefined) {
      nodes.push(<a key={index++} href={match[7]} target="_blank" rel="noreferrer" className="underline">{match[6]}</a>)
    }
    offset = position + match[0].length
  }
  if (offset < text.length) nodes.push(text.slice(offset))
  return nodes
}

function renderChapterBody(text: string): ReactNode[] {
  return text.split(/\n{2,}/).map((block, index) => {
    if (block.startsWith('### ')) return <h3 key={index} className="mb-4 text-xl font-bold">{renderInline(block.slice(4))}</h3>
    if (block.startsWith('## ')) return <h2 key={index} className="mb-4 text-2xl font-bold">{renderInline(block.slice(3))}</h2>
    if (block.startsWith('> ')) return <blockquote key={index} className="mb-5 border-l-2 border-current/30 pl-4 italic">{renderInline(block.slice(2))}</blockquote>
    const lines = block.split('\n')
    if (lines.every((line) => line.startsWith('• '))) {
      return <ul key={index} className="mb-5 list-disc pl-6">{lines.map((line, lineIndex) => <li key={lineIndex}>{renderInline(line.slice(2))}</li>)}</ul>
    }
    return <p key={index} className="mb-5 whitespace-pre-wrap">{lines.map((line, lineIndex) => <span key={lineIndex}>{lineIndex > 0 && <br />}{renderInline(line)}</span>)}</p>
  })
}

function makeEditorDraft(draft: Partial<Work> | null, work?: Work, initialChapterNumber = 1): EditorDraft {
  const chapters = [...(work?.chapters ?? draft?.chapters ?? [])]
  if (!chapters.length) {
    chapters.push({ number: 1, title: work?.chapterTitle ?? 'Chapter 1', body: work?.chapterBody ?? '', authorNote: '' })
  }
  if (initialChapterNumber > chapters.length) {
    chapters.push({
      number: initialChapterNumber,
      title: `Chapter ${initialChapterNumber}`,
      body: '',
      authorNote: '',
    })
  }
  return {
    title: work?.title ?? draft?.title ?? '',
    blurb: work?.synopsis ?? draft?.synopsis ?? '',
    genre: work?.genre ?? draft?.genre ?? 'Choose genre',
    language: normalizeWorkLanguage(work?.language ?? draft?.language ?? 'Filipino'),
    rating: work?.rating ?? draft?.rating ?? 'All ages',
    status: work?.status ?? draft?.status ?? 'Draft',
    coverImageUrl: work?.coverImageUrl ?? draft?.coverImageUrl ?? '',
    contentWarnings: work?.contentWarnings ?? draft?.contentWarnings ?? [],
    moods: work?.moods ?? draft?.moods ?? [],
    chapters: chapters.map((chapter, index) => ({
      ...chapter,
      number: chapter.number ?? index + 1,
      authorNote: chapter.authorNote ?? '',
      clientKey: newChapterKey(),
    })),
    selectedChapter: initialChapterNumber,
  }
}

function languageCode(language: string) {
  if (language === 'Tagalog' || language === 'Filipino') return 'fil'
  if (language === 'English') return 'en'
  return 'en'
}

const PHONE_QUERY = '(max-width: 640px)'

function subscribeToPhone(onChange: () => void) {
  const query = window.matchMedia(PHONE_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function isPhoneNow() {
  return window.matchMedia(PHONE_QUERY).matches
}

// Esc closes a dialog, and Tab stays inside it
function trapDialogKeys(event: ReactKeyboardEvent<HTMLElement>, close: () => void) {
  if (event.defaultPrevented) return
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
    return
  }
  if (event.key !== 'Tab') return
  const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
    'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]',
  )).filter((element) => element.offsetParent !== null || element.matches('input[type="file"]'))
  const first = focusable[0]
  const last = focusable.at(-1)
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last?.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first?.focus()
  }
}

export function StoryEditorView({
  go,
  work,
  initialChapterNumber = 1,
  onBack,
  onSaved,
}: {
  go: (route: Route) => void
  work?: Work
  initialChapterNumber?: number
  onBack?: () => void
  onSaved?: () => void | Promise<void>
}) {
  const router = useRouter()
  const { draft, addWork, clearDraft, updateWork, deleteWork: deleteWorkFromStore, refreshWorks, chapterExtras } = useWorks()
  const { currentUserId } = useAppState()
  const [editor, setEditor] = useState(() => makeEditorDraft(draft, work, initialChapterNumber))
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [style, setStyle] = useState<StyleSettings>({
    font: 'serif',
    textSize: 18,
    spacing: 'relaxed',
    width: 'medium',
    alignment: 'left',
    theme: 'paper',
    focus: false,
    typewriter: false,
    autosave: true,
  })
  const [saving, setSaving] = useState(false)
  const [savedStatus, setSavedStatus] = useState('Autosave is on')
  const [error, setError] = useState<string | null>(null)
  const [headerUploading, setHeaderUploading] = useState(false)
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [scheduleValue, setScheduleValue] = useState('')
  const [showChapters, setShowChapters] = useState(true)
  const [showComfort, setShowComfort] = useState(true)
  const [publishMenuOpen, setPublishMenuOpen] = useState(false)
  const [chapterMoveStatus, setChapterMoveStatus] = useState('')
  const publishMenuRef = useRef<HTMLDivElement>(null)

  // The publish menu closes on a click outside it or on Escape.
  useEffect(() => {
    if (!publishMenuOpen) return
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !publishMenuRef.current?.contains(event.target as Node)) {
        setPublishMenuOpen(false)
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [publishMenuOpen])

  // The writing box grows with the chapter, so the page scrolls instead of the
  // box scrolling inside itself.
  const growEditor = useCallback(() => {
    const textarea = editorRef.current
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${textarea.scrollHeight + 2}px`
  }, [])


  const [preview, setPreview] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [showDetails, setShowDetails] = useState(false)
  const detailsTriggerRef = useRef<HTMLButtonElement>(null)
  const detailsTitleRef = useRef<HTMLInputElement>(null)
  const [deleteConfirm, setDeleteConfirm] = useState(false)

  // The Story details dialog: focus its first field and keep the page behind it still
  useEffect(() => {
    if (!showDetails) return
    detailsTitleRef.current?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [showDetails])

  const detailsReturnRef = useRef<HTMLElement | null>(null)

  const openDetails = (opener: HTMLElement) => {
    detailsReturnRef.current = opener
    setShowDetails(true)
  }

  const closeDetails = () => {
    setShowDetails(false)
    ;(detailsReturnRef.current ?? detailsTriggerRef.current)?.focus()
  }

  const handleDetailsKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => trapDialogKeys(event, closeDetails)

  // Phones: the sidebars open as bottom sheets from the tools bar
  const isPhone = useSyncExternalStore(subscribeToPhone, isPhoneNow, () => false)
  const [sheet, setSheet] = useState<'chapters' | 'comfort' | 'publish' | null>(null)
  const activeSheet = isPhone ? sheet : null
  const sheetReturnRef = useRef<HTMLElement | null>(null)
  const sheetCloseRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!activeSheet) return
    sheetCloseRef.current?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [activeSheet])

  const openSheet = (name: 'chapters' | 'comfort' | 'publish', opener: HTMLElement) => {
    sheetReturnRef.current = opener
    setSheet(name)
  }

  const closeSheet = () => {
    setSheet(null)
    sheetReturnRef.current?.focus()
  }

  const sheetBar = (label: string) => (
    <div className="editor-sheet-bar">
      <span aria-hidden="true" className="editor-sheet-handle" />
      <button ref={sheetCloseRef} type="button" onClick={closeSheet} aria-label={`Close ${label}`} className="round-btn">
        <X aria-hidden="true" />
      </button>
    </div>
  )
  const editorRef = useRef<HTMLTextAreaElement>(null)
  const restoredRef = useRef(false)
  const historyRef = useRef<string[]>([''])
  const historyIndexRef = useRef(0)

  useEffect(() => {
    historyRef.current = [activeChapter?.body ?? '']
    historyIndexRef.current = 0
  }, [editor.selectedChapter])

  const activeChapterIndex = Math.max(0, editor.chapters.findIndex((chapter) => chapter.number === editor.selectedChapter))
  const activeChapter = editor.chapters[activeChapterIndex] ?? editor.chapters[0]
  const body = activeChapter?.body ?? ''
  const words = body.trim() ? body.trim().split(/\s+/).length : 0
  const minutes = Math.ceil(words / 200)

  useLayoutEffect(growEditor, [growEditor, body, style.textSize, style.spacing, style.font, style.width, preview])

  // Width changes (columns hidden or shown, window resized) rewrap the text.
  useEffect(() => {
    const textarea = editorRef.current
    if (!textarea) return
    const observer = new ResizeObserver(growEditor)
    observer.observe(textarea.parentElement ?? textarea)
    return () => observer.disconnect()
  }, [growEditor, preview])
  const storageKey = currentUserId ? `storylines-editor-draft:${currentUserId}:${work?.id ?? 'new'}` : null

  useEffect(() => {
    try {
      const savedStyle = window.localStorage.getItem(STYLES_STORAGE_KEY)
      if (savedStyle) setStyle((current) => ({ ...current, ...JSON.parse(savedStyle) }))
    } catch (storageError) {
      setError(storageError instanceof Error ? `Could not restore editor preferences: ${storageError.message}` : 'Could not restore editor preferences.')
    }
  }, [])

  useEffect(() => {
    if (!storageKey) {
      restoredRef.current = true
      return
    }
    try {
      const stored = window.localStorage.getItem(storageKey)
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<EditorDraft>
        if (Array.isArray(parsed.chapters) && parsed.chapters.length) {
          setEditor((current) => ({
            ...current,
            ...parsed,
            selectedChapter: initialChapterNumber,
            chapters: parsed.chapters!.map((chapter, index) => ({
              id: chapter.id,
              clientKey: chapter.clientKey ?? newChapterKey(),
              number: chapter.number ?? index + 1,
              title: chapter.title ?? `Chapter ${index + 1}`,
              body: chapter.body ?? '',
              authorNote: chapter.authorNote ?? '',
              headerImageUrl: chapter.headerImageUrl,
              publishAt: chapter.publishAt,
            })),
          }))
        }
      }
    } catch (storageError) {
      setError(storageError instanceof Error ? `Could not restore your local draft: ${storageError.message}` : 'Could not restore your local draft.')
    } finally {
      restoredRef.current = true
    }
  }, [storageKey])

  useEffect(() => {
    if (!restoredRef.current || !storageKey || !style.autosave) return
    const timeout = window.setTimeout(() => {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(editor))
        setSavedStatus(`Autosaved on this device · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`)
      } catch (storageError) {
        setSavedStatus('Autosave unavailable')
        setError(storageError instanceof Error ? `Could not save local draft: ${storageError.message}` : 'Could not save local draft.')
      }
    }, 900)
    return () => window.clearTimeout(timeout)
  }, [editor, storageKey, style.autosave])

  useEffect(() => {
    try {
      window.localStorage.setItem(STYLES_STORAGE_KEY, JSON.stringify(style))
    } catch (storageError) {
      setError(storageError instanceof Error ? `Could not save editor preferences: ${storageError.message}` : 'Could not save editor preferences.')
    }
  }, [style])

  const updateChapter = (patch: Partial<EditorChapter>) => {
    if (!activeChapter) return
    setEditor((current) => ({
      ...current,
      chapters: current.chapters.map((chapter) => chapter.number === activeChapter.number ? { ...chapter, ...patch } : chapter),
    }))
    setSavedStatus('Unsaved changes')
  }

  const addChapter = () => {
    if (editor.chapters.length >= 50) {
      setError('Hanggang 50 kabanata muna ang puwedeng ilagay sa isang story.')
      return
    }
    const number = Math.max(0, ...editor.chapters.map((chapter) => chapter.number)) + 1
    setEditor((current) => ({
      ...current,
      chapters: [...current.chapters, { number, title: `Chapter ${number}`, body: '', authorNote: '', clientKey: newChapterKey() }],
      selectedChapter: number,
    }))
    setPreview(false)
    setError(null)
  }

  // Moves a chapter in the list. The active chapter stays open wherever it lands.
  const moveChapter = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= editor.chapters.length) return
    const chapters = [...editor.chapters]
    const [moved] = chapters.splice(fromIndex, 1)
    chapters.splice(toIndex, 0, moved)
    const activeKey = activeChapter ? chapterKey(activeChapter) : null
    const renumbered = chapters.map((chapter, index) => ({ ...chapter, number: index + 1 }))
    const activeIndex = renumbered.findIndex((chapter) => chapterKey(chapter) === activeKey)
    setEditor((current) => ({
      ...current,
      chapters: renumbered,
      selectedChapter: activeIndex >= 0 ? activeIndex + 1 : current.selectedChapter,
    }))
    setChapterMoveStatus(`${moved.title || 'Untitled chapter'} is now chapter ${toIndex + 1}.`)
    setSavedStatus('Unsaved changes')
  }

  const chapterSortable = useSortableList({
    keys: editor.chapters.map(chapterKey),
    onMove: moveChapter,
    disabled: saving,
  })

  const addText = (before: string, after = '') => {
    const textarea = editorRef.current
    const start = textarea?.selectionStart ?? body.length
    const end = textarea?.selectionEnd ?? body.length
    const selection = body.slice(start, end)
    const nextBody = `${body.slice(0, start)}${before}${selection}${after}${body.slice(end)}`
    replaceBody(nextBody)
    requestAnimationFrame(() => {
      if (!textarea) return
      textarea.focus()
      const cursorStart = start + before.length
      const cursorEnd = cursorStart + selection.length
      textarea.setSelectionRange(cursorStart, cursorEnd)
    })
  }

  const replaceBody = (nextBody: string) => {
    const history = historyRef.current.slice(0, historyIndexRef.current + 1)
    if (history[history.length - 1] !== nextBody) {
      history.push(nextBody)
      historyRef.current = history.slice(-100)
      historyIndexRef.current = historyRef.current.length - 1
    }
    updateChapter({ body: nextBody })
  }

  const formatSelection = (before: string, after = before) => {
    const textarea = editorRef.current
    const start = textarea?.selectionStart ?? body.length
    const end = textarea?.selectionEnd ?? body.length
    const selected = body.slice(start, end)
    const next = `${body.slice(0, start)}${before}${selected}${after}${body.slice(end)}`
    replaceBody(next)
    requestAnimationFrame(() => {
      if (!textarea) return
      textarea.focus()
      const contentStart = start + before.length
      textarea.setSelectionRange(contentStart, contentStart + selected.length)
    })
  }

  const formatBlock = (kind: 'paragraph' | 'heading' | 'subheading') => {
    const textarea = editorRef.current
    const start = textarea?.selectionStart ?? body.length
    const end = textarea?.selectionEnd ?? body.length
    const lineStart = body.lastIndexOf('\n', Math.max(0, start - 1)) + 1
    const nextBreak = body.indexOf('\n', end)
    const lineEnd = nextBreak === -1 ? body.length : nextBreak
    const selectedLines = body.slice(lineStart, lineEnd).split('\n')
    const prefix = kind === 'heading' ? '## ' : kind === 'subheading' ? '### ' : ''
    const formatted = selectedLines.map((line) => {
      const content = line.replace(/^#{1,3}\s+/, '')
      return content ? `${prefix}${content}` : content
    }).join('\n')
    replaceBody(`${body.slice(0, lineStart)}${formatted}${body.slice(lineEnd)}`)
    requestAnimationFrame(() => {
      textarea?.focus()
      textarea?.setSelectionRange(lineStart, lineStart + formatted.length)
    })
  }

  const insertUrl = (kind: 'image' | 'link') => {
    const rawUrl = window.prompt(kind === 'image' ? 'Ilagay ang image URL' : 'Ilagay ang link URL')
    if (!rawUrl) return
    let url: URL
    try {
      url = new URL(rawUrl)
    } catch {
      setError('Hindi valid ang URL. Gumamit ng buong https:// address.')
      return
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      setError('Gumamit ng http:// o https:// URL.')
      return
    }
    const label = window.prompt(kind === 'image' ? 'Ilagay ang alt text' : 'Ilagay ang link text')
    if (label === null) return
    addText(kind === 'image' ? `![${label}](${url.toString()})` : `[${label || url.hostname}](${url.toString()})`)
    setError(null)
  }

  const uploadHeaderImage = async (file: File | undefined) => {
    if (!file) return
    setHeaderUploading(true)
    setError(null)
    try {
      const uploaded = await uploadCreatorCover(file)
      updateChapter({ headerImageUrl: uploaded.imageUrl })
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Hindi na-upload ang header image. Subukan ulit.')
    } finally {
      setHeaderUploading(false)
    }
  }

  const scheduleChapter = () => {
    const when = scheduleValue ? new Date(scheduleValue) : null
    if (!when || Number.isNaN(when.getTime())) {
      setError('Pumili ng petsa at oras para sa kabanatang ito.')
      return
    }
    const now = currentTime()
    if (when.getTime() < now + 60_000) {
      setError('Pumili ng oras na hindi pa lumilipas.')
      return
    }
    if (when.getTime() > now + 365 * 24 * 60 * 60 * 1000) {
      setError('Puwedeng mag-schedule hanggang isang taon mula ngayon.')
      return
    }
    if (!activeChapter?.title.trim() || !activeChapter.body.trim()) {
      setError('Lagyan ng pamagat at text ang kabanata bago ito i-schedule.')
      return
    }
    setScheduleOpen(false)
    void save(editor.status, { publishAt: when.toISOString() })
  }

  /* ---------- Version history (snapshots kept on this device) ---------- */
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [versions, setVersions] = useState<ChapterVersion[]>([])
  const [versionsRevision, setVersionsRevision] = useState(0)
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null)
  const [diffMode, setDiffMode] = useState<DiffMode>('inline')
  const [restoreConfirm, setRestoreConfirm] = useState(false)
  const [versionsBusy, setVersionsBusy] = useState(false)
  // Which delete is waiting for confirmation: one version, or all of this chapter's
  const [versionDelete, setVersionDelete] = useState<{ id: string } | 'all' | null>(null)
  const versionReturnRef = useRef<HTMLElement | null>(null)
  const versionCloseRef = useRef<HTMLButtonElement>(null)
  const versionBackRef = useRef<HTMLButtonElement>(null)
  // When each chapter last got an autosave snapshot
  const lastAutosaveSnapshotRef = useRef(new Map<string, number>())
  const autosaveSeenRef = useRef(new Map<string, string>())
  const versionStoryId = work?.id ?? `new:${currentUserId ?? 'guest'}`
  const versionChapterId = activeChapter ? chapterKey(activeChapter) : null
  const versionTitle = activeChapter?.title ?? ''
  const versionBody = activeChapter?.body ?? ''
  const selectedVersion = versions.find((version) => version.id === selectedVersionId && version.chapterId === versionChapterId) ?? null
  const showVersionPanel = versionsOpen && !isPhone

  useEffect(() => {
    if (!versionsOpen || !versionChapterId) return
    let active = true
    versionStore.list(versionStoryId, versionChapterId)
      .then((rows) => {
        if (active) setVersions(rows)
      })
      .catch((versionError: unknown) => console.error('Could not load chapter versions', versionError))
    return () => {
      active = false
    }
  }, [versionsOpen, versionStoryId, versionChapterId, versionsRevision])

  // The panel's close button takes focus when it opens; phones also keep the page behind still
  useEffect(() => {
    if (!versionsOpen) return
    versionCloseRef.current?.focus()
    if (!isPhone) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [versionsOpen, isPhone])

  // Phones: the full-screen comparison starts at its Back button
  useEffect(() => {
    if (isPhone && selectedVersionId) versionBackRef.current?.focus()
  }, [isPhone, selectedVersionId])

  // Autosave: once the open chapter's text changed, a snapshot 2 seconds after typing stops,
  // at most one every 5 minutes per chapter. A change inside those 5 minutes is saved when they end.
  useEffect(() => {
    if (!style.autosave || !versionChapterId) return
    const text = `${versionTitle}\n${versionBody}`
    const seen = autosaveSeenRef.current
    if (!seen.has(versionChapterId)) {
      seen.set(versionChapterId, text)
      return
    }
    if (seen.get(versionChapterId) === text) return
    const last = lastAutosaveSnapshotRef.current.get(versionChapterId) ?? 0
    const wait = Math.max(2000, last + 5 * 60_000 - currentTime())
    const timer = window.setTimeout(() => {
      lastAutosaveSnapshotRef.current.set(versionChapterId, currentTime())
      seen.set(versionChapterId, text)
      versionStore.add({ storyId: versionStoryId, chapterId: versionChapterId, source: 'autosave', title: versionTitle, content: versionBody })
        .then(() => setVersionsRevision((value) => value + 1))
        .catch((versionError: unknown) => console.error('Could not save an autosave version', versionError))
    }, wait)
    return () => window.clearTimeout(timer)
  }, [style.autosave, versionStoryId, versionChapterId, versionTitle, versionBody])

  const addSnapshot = async (source: ChapterVersionSource) => {
    if (!activeChapter) return null
    try {
      const version = await versionStore.add({
        storyId: versionStoryId,
        chapterId: chapterKey(activeChapter),
        source,
        title: activeChapter.title,
        content: activeChapter.body,
      })
      setVersionsRevision((value) => value + 1)
      return version
    } catch (versionError) {
      console.error('Could not save a chapter version', versionError)
      return null
    }
  }

  // After a save: snapshots of chapters that just got saved ids move to those ids,
  // then the open chapter gets a snapshot. This keeps running after the editor closes.
  const recordSavedVersion = async (source: ChapterVersionSource, savedChapters: EditorChapter[], savedWorkId: string) => {
    try {
      const active = savedChapters[activeChapterIndex]
      if (!active) return
      const ids = savedChapters.some((chapter) => !chapter.id) ? await fetchChapterIds(savedWorkId) : new Map<number, string>()
      for (const chapter of savedChapters) {
        const savedId = chapter.id ?? ids.get(chapter.number)
        if (savedId) {
          await versionStore.rekey({ storyId: versionStoryId, chapterId: chapterKey(chapter) }, { storyId: savedWorkId, chapterId: savedId })
        }
      }
      await versionStore.add({
        storyId: savedWorkId,
        chapterId: active.id ?? ids.get(active.number) ?? chapterKey(active),
        source,
        title: active.title,
        content: active.body,
      })
    } catch (versionError) {
      console.error('Story saved, but its version could not be kept', versionError)
    }
  }

  const closeVersions = () => {
    setVersionsOpen(false)
    setSelectedVersionId(null)
    setRestoreConfirm(false)
    versionReturnRef.current?.focus()
  }

  const toggleVersions = (opener: HTMLElement) => {
    if (versionsOpen) {
      closeVersions()
      return
    }
    versionReturnRef.current = opener
    setVersionsOpen(true)
  }

  const saveCurrentVersion = async () => {
    setVersionsBusy(true)
    await addSnapshot('manual')
    setVersionsBusy(false)
  }

  const deleteVersions = async () => {
    const target = versionDelete
    if (!target || !versionChapterId) return
    setVersionsBusy(true)
    try {
      if (target === 'all') await versionStore.removeChapter(versionStoryId, versionChapterId)
      else await versionStore.remove(target.id)
      if (target === 'all' || target.id === selectedVersionId) setSelectedVersionId(null)
    } catch (versionError) {
      setError(versionError instanceof Error ? `Could not delete the version: ${versionError.message}` : 'Could not delete the version.')
    } finally {
      setVersionDelete(null)
      setVersionsBusy(false)
      setVersionsRevision((value) => value + 1)
      versionCloseRef.current?.focus()
    }
  }

  // Keeps the current draft as a version, then loads the old text as unsaved changes
  const restoreVersion = async () => {
    const version = selectedVersion
    if (!version) return
    setVersionsBusy(true)
    await addSnapshot('restore')
    updateChapter({ title: version.title })
    replaceBody(version.content)
    setRestoreConfirm(false)
    setSelectedVersionId(null)
    setVersionsBusy(false)
    versionCloseRef.current?.focus()
  }

  const save = async (status: 'Draft' | 'Ongoing' | 'Complete', activeChapterPatch?: Partial<EditorChapter>) => {
    if (!editor.title.trim()) {
      setError('Lagyan muna ng pamagat ang story.')
      setShowDetails(true)
      return
    }
    if (status !== 'Draft' && editor.chapters.every((chapter) => !chapter.body.trim())) {
      setError('Hindi pa puwedeng i-publish. Lagyan ng text ang kahit isang kabanata. Hindi kailangan ang cover image.')
      return
    }
    if (status !== 'Draft' && editor.chapters.some((chapter) => !chapter.title.trim())) {
      setError('Hindi pa puwedeng i-publish. Lagyan ng pamagat ang bawat kabanata.')
      return
    }
    if (status === 'Draft' && editor.chapters.some((chapter) => !chapter.title.trim())) {
      setError('Lagyan ng pamagat ang bawat kabanata bago i-save ang draft.')
      return
    }
    setSaving(true)
    setError(null)
    let uploadedCoverUrl: string | null = null
    try {
      const uploadedCover = coverFile ? await uploadCreatorCover(coverFile) : null
      uploadedCoverUrl = uploadedCover?.imageUrl ?? null
      const nextCoverUrl = uploadedCover?.imageUrl ?? (editor.coverImageUrl || undefined)
      const story = {
        title: editor.title.trim(),
        type: 'story' as const,
        authorId: work?.authorId ?? 'me',
        synopsis: editor.blurb,
        genre: editor.genre === 'Choose genre' ? undefined : editor.genre,
        moods: editor.moods,
        language: editor.language,
        rating: editor.rating,
        coverImageUrl: nextCoverUrl,
        contentWarnings: editor.contentWarnings,
        status,
        chapters: editor.chapters
          .map((chapter) => (activeChapterPatch && chapter.number === activeChapter?.number ? { ...chapter, ...activeChapterPatch } : chapter))
          .map((chapter, index) => ({ ...chapter, number: index + 1 })),
      }
      let savedWorkId = work?.id
      if (work) await updateWork(work.id, story)
      else savedWorkId = (await addWork(story)).id
      if (work?.coverImageUrl && work.coverImageUrl !== nextCoverUrl) {
        try {
          await deleteCreatorCoverByUrl(work.coverImageUrl)
        } catch (cleanupError) {
          console.error('Story saved, but previous cover could not be removed', cleanupError)
        }
      }
      if (!work) clearDraft()
      if (storageKey) window.localStorage.removeItem(storageKey)
      await refreshWorks()
      if (savedWorkId) void recordSavedVersion(status === 'Draft' ? 'draft' : 'publish', story.chapters, savedWorkId)
      setSavedStatus(activeChapterPatch?.publishAt
        ? 'Chapter scheduled'
        : status === 'Draft' ? 'Draft saved to your account' : 'Published successfully')
      if (onSaved) await onSaved()
      else if (!work) go('/create/works')
      else router.push('/create/works')
    } catch (saveError) {
      if (uploadedCoverUrl) {
        try {
          await deleteCreatorCoverByUrl(uploadedCoverUrl)
        } catch (cleanupError) {
          console.error('Could not clean up an unsaved story cover image', cleanupError)
        }
      }
      setError(saveError instanceof Error ? saveError.message : 'Hindi na-save ang story. Subukan ulit.')
    } finally {
      setSaving(false)
    }
  }

  const deleteWork = async () => {
    if (!work) return
    setSaving(true)
    setError(null)
    try {
      await deleteWorkFromStore(work.id)
      if (storageKey) window.localStorage.removeItem(storageKey)
      router.push('/create/works')
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Hindi na-delete ang story.')
      setSaving(false)
    }
  }

  const handleShortcut = useCallback((event: KeyboardEvent) => {
    const modifier = event.ctrlKey || event.metaKey
    if (!modifier) return
    if (event.key.toLowerCase() === 's') {
      event.preventDefault()
      void save('Draft')
    } else if (event.key.toLowerCase() === 'b') {
      event.preventDefault()
      formatSelection('**')
    } else if (event.key.toLowerCase() === 'i') {
      event.preventDefault()
      formatSelection('*')
    } else if (event.key === 'Enter') {
      event.preventDefault()
      void save('Ongoing')
    }
  }, [editor, work, storageKey])

  useEffect(() => {
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [handleShortcut])

  useEffect(() => {
    if (style.typewriter && editorRef.current) {
      editorRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
  }, [activeChapterIndex, style.typewriter])

  const styleButton = <T extends string>(
    value: T,
    selected: T,
    onSelect: (value: T) => void,
    label: string,
  ) => (
    <button
      key={value}
      type="button"
      aria-pressed={selected === value}
      onClick={() => onSelect(value)}
    >
      {label}
    </button>
  )

  // The `!` lets each theme replace the card background that Panel sets
  const themeClasses = {
    paper: 'bg-card text-card-foreground',
    sepia: 'bg-[#f1e3cb]! text-[#4b3325]',
    night: 'bg-[#241b18]! text-[#f2e8da]',
    contrast: 'bg-black! text-white',
  }
  const fontClasses = {
    serif: 'font-serif',
    sans: 'font-sans',
    dyslexic: 'font-sans tracking-wide',
    mono: 'font-mono',
  }
  const spacingClasses = { snug: 'leading-6', relaxed: 'leading-8', airy: 'leading-10' }
  const widthClasses = { narrow: 'max-w-xl', medium: 'max-w-3xl', wide: 'max-w-none' }
  const publicationRequirements = [
    { label: 'Story title', complete: Boolean(editor.title.trim()) },
    { label: 'Title for every chapter', complete: editor.chapters.every((chapter) => Boolean(chapter.title.trim())) },
    { label: 'Text in at least one chapter', complete: editor.chapters.some((chapter) => Boolean(chapter.body.trim())) },
  ]
  const requirementsMet = publicationRequirements.filter((requirement) => requirement.complete).length
  const isDraft = !work || work.status === 'Draft'

  return (
    <div className={style.focus ? 'sl-page editor-focus fixed inset-0 z-40 overflow-y-auto p-4 sm:p-6' : 'sl-page w-full'}>
      <div className="editor-page">
        <div className="editor-bar">
          {!style.focus && (
            <button
              type="button"
              onClick={() => setShowChapters((value) => !value)}
              aria-label={showChapters ? 'Hide chapters' : 'Show chapters'}
              aria-pressed={showChapters}
              className="editor-icon-btn editor-icon-btn-square"
            >
              <PanelLeft aria-hidden="true" />
            </button>
          )}
          {onBack && (
            <>
              <button type="button" onClick={onBack} className="editor-back">
                <ArrowLeft aria-hidden="true" /> <span className="editor-back-label">Back to project</span>
              </button>
              <span aria-hidden="true" className="editor-crumb-sep">/</span>
            </>
          )}
          <h1 className="editor-bar-title font-serif">{editor.title || 'Untitled story'}</h1>
          <span aria-hidden="true" className="editor-crumb-sep">/</span>
          <span className="editor-bar-chapter">
          <label className="editor-chapter-picker">
            <span className="sr-only">Chapter</span>
            <select
              value={activeChapter?.number ?? 1}
              onChange={(event) => { setEditor((current) => ({ ...current, selectedChapter: Number(event.target.value) })); setPreview(false) }}
            >
              {editor.chapters.map((chapter) => (
                <option key={chapterKey(chapter)} value={chapter.number}>{chapter.title || 'Untitled chapter'}</option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" />
          </label>
          <span className={`studio-pill ${isDraft ? 'studio-pill-ongoing' : 'studio-pill-published'}`}>{isDraft ? 'Draft' : 'Published'}</span>
          </span>
          <p aria-live="polite" className="editor-saved">
            <span aria-hidden="true" className="editor-saved-dot" />
            {savedStatus}
          </p>
          <button
            type="button"
            onClick={(event) => toggleVersions(event.currentTarget)}
            aria-label="Version history"
            aria-expanded={versionsOpen}
            aria-controls={VERSION_PANEL_ID}
            className="version-history-icon"
          >
            <History aria-hidden="true" />
          </button>
          <div className="editor-bar-actions">
            {!style.focus && (
              <button
                type="button"
                onClick={() => setShowComfort((value) => !value)}
                aria-label="Reading comfort"
                aria-expanded={showComfort}
                aria-controls="editor-comfort"
                className="editor-icon-btn"
              >
                <ALargeSmall aria-hidden="true" />
              </button>
            )}
            <Button type="button" variant="outline" onClick={() => setPreview((value) => !value)} className="studio-btn studio-btn-outline flow-btn flow-btn-small">
              <Eye data-icon="inline-start" /> {preview ? 'Back to editor' : 'Preview as reader'}
            </Button>
            <div className="editor-bar-save">
            <Button type="button" variant="outline" disabled={saving} onClick={() => void save('Draft')} className="studio-btn studio-btn-outline flow-btn flow-btn-small">
              <Save data-icon="inline-start" /> Save draft
            </Button>
            <div className="editor-publish-split" ref={publishMenuRef}>
              <button
                type="button"
                disabled={saving}
                onClick={(event) => {
                  // On phones this opens the Publish sheet, which holds the publish options
                  if (isPhone) openSheet('publish', event.currentTarget)
                  else void save(editor.status === 'Draft' ? 'Ongoing' : editor.status)
                }}
                aria-haspopup={isPhone ? 'dialog' : undefined}
                aria-expanded={isPhone ? activeSheet === 'publish' : undefined}
                className="editor-publish-main"
              >
                {saving ? 'Saving…' : work?.status === 'Ongoing' || work?.status === 'Complete' ? 'Save & publish' : 'Publish…'}
              </button>
              <button
                type="button"
                onClick={() => setPublishMenuOpen((open) => !open)}
                aria-label="Publish options"
                aria-haspopup="menu"
                aria-expanded={publishMenuOpen}
                className="editor-publish-more"
              >
                <ChevronDown aria-hidden="true" />
              </button>
              {publishMenuOpen && (
                <div role="menu" aria-label="Publish options" className="editor-publish-menu">
                  <button type="button" role="menuitem" disabled={saving} onClick={() => { setPublishMenuOpen(false); void save('Ongoing') }}>
                    Publish now
                  </button>
                  {chapterExtras && activeChapter && !isChapterScheduled(activeChapter) && (
                    <button type="button" role="menuitem" onClick={() => { setPublishMenuOpen(false); setScheduleOpen(true) }}>
                      <Clock aria-hidden="true" /> Schedule…
                    </button>
                  )}
                  {work && (
                    <button type="button" role="menuitem" onClick={() => { setPublishMenuOpen(false); setDeleteConfirm(true) }} className="editor-publish-menu-danger">
                      Delete story
                    </button>
                  )}
                </div>
              )}
            </div>
            </div>
            <button
              type="button"
              onClick={(event) => toggleVersions(event.currentTarget)}
              aria-expanded={versionsOpen}
              aria-controls={VERSION_PANEL_ID}
              className="version-history-btn"
            >
              <Clock aria-hidden="true" /> Version History
            </button>
          </div>
        </div>

        {error && <p role="alert" className="flow-alert">{error}</p>}

        {style.focus && (
          <div className="editor-bar justify-between">
            <span className="text-sm font-bold">Focus mode</span>
            <button type="button" onClick={() => setStyle((current) => ({ ...current, focus: false }))} className="studio-btn studio-btn-outline">
              <X className="size-4" /> Exit focus mode
            </button>
          </div>
        )}

        <div className={`editor-grid ${style.focus ? 'editor-grid-focus' : ''} ${showChapters ? '' : 'editor-grid-no-chapters'} ${showVersionPanel ? 'editor-grid-versions' : ''}`}>
          {!style.focus && (showChapters || activeSheet === 'chapters') && (
            <aside
              className={`editor-side editor-side-left ${activeSheet === 'chapters' ? 'editor-sheet' : ''}`}
              role={activeSheet === 'chapters' ? 'dialog' : undefined}
              aria-modal={activeSheet === 'chapters' ? true : undefined}
              aria-label={activeSheet === 'chapters' ? 'Chapters' : 'Chapters and story details'}
              onKeyDown={activeSheet === 'chapters' ? (event) => trapDialogKeys(event, closeSheet) : undefined}
            >
              {activeSheet === 'chapters' && sheetBar('chapters')}
              <Panel className="flow-card editor-side-card">
                <div className="editor-card-head">
                  <h2 className="studio-label">Chapters</h2>
                  <button type="button" onClick={addChapter} aria-label="Add chapter" className="editor-round-add"><Plus aria-hidden="true" /></button>
                </div>
                {editor.chapters.length > 1 && <p id="editor-chapter-hint" className="sr-only">Drag a handle, or focus it and use the up and down arrow keys, to reorder chapters.</p>}
                <p className="sr-only" aria-live="polite">{chapterMoveStatus}</p>
                <ol className="editor-chapter-list">
                  {editor.chapters.map((chapter, index) => {
                    const chapterWords = chapter.body.trim() ? chapter.body.trim().split(/\s+/).length : 0
                    const chapterState = isChapterScheduled(chapter) ? 'Scheduled' : isDraft ? 'Draft' : 'Published'
                    return (
                      <li
                        key={chapterKey(chapter)}
                        ref={chapterSortable.itemRef(chapterKey(chapter))}
                        style={chapterSortable.itemStyle(index)}
                        className={`editor-chapter-row ${chapterSortable.draggingIndex === index ? 'is-dragging' : ''}`}
                      >
                        {editor.chapters.length > 1 && (
                          <button
                            type="button"
                            {...chapterSortable.handleProps(index)}
                            aria-label={`Move ${chapter.title || 'Untitled chapter'}. Chapter ${index + 1} of ${editor.chapters.length}.`}
                            aria-describedby="editor-chapter-hint"
                            className="editor-chapter-grip"
                          >
                            <GripVertical aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => { setEditor((current) => ({ ...current, selectedChapter: chapter.number })); setPreview(false) }}
                          aria-current={chapter.number === activeChapter?.number ? 'true' : undefined}
                          className="editor-chapter"
                        >
                          <span>{chapter.number} · {chapter.title || 'Untitled chapter'}</span>
                          <span>{chapterState} · {chapterWords.toLocaleString()} {chapterWords === 1 ? 'word' : 'words'}</span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
                <Button type="button" variant="outline" onClick={addChapter} className="studio-btn studio-btn-dashed flow-btn flow-btn-small editor-add-chapter"><Plus data-icon="inline-start" /> Add chapter</Button>
              </Panel>

              <Panel className="flow-card editor-side-card editor-ready">
                <h2 className="studio-label">Before you publish</h2>
                <p className="editor-ready-text">Complete these story requirements.</p>
                <div aria-hidden="true" className="editor-progress">
                  <div style={{ width: `${(requirementsMet / publicationRequirements.length) * 100}%` }} />
                </div>
                <ul>
                  {publicationRequirements.map((requirement) => (
                    <li key={requirement.label} className={requirement.complete ? 'is-done' : undefined}>
                      <span aria-hidden="true" className="editor-ready-mark">
                        {requirement.complete && <Check />}
                      </span>
                      {requirement.label}
                      <span className="sr-only">{requirement.complete ? ' complete' : ' required'}</span>
                    </li>
                  ))}
                </ul>
                <p className="editor-ready-text">A cover image is optional—you can add one later.</p>
              </Panel>

              <Panel className="flow-card editor-details">
                <button
                  ref={detailsTriggerRef}
                  type="button"
                  onClick={(event) => openDetails(event.currentTarget)}
                  aria-haspopup="dialog"
                  aria-expanded={showDetails}
                  className="editor-details-toggle studio-label"
                >
                  Story details <Maximize2 aria-hidden="true" className="size-4" />
                </button>
              </Panel>
            </aside>
          )}

          <main className={`editor-main min-w-0 ${style.focus ? 'mx-auto w-full max-w-4xl' : ''}`}>
            {selectedVersion && !isPhone ? (
              <ChapterDiffView
                key={selectedVersion.id}
                oldVersion={selectedVersion}
                newVersion={{ title: versionTitle, content: versionBody }}
                versionLabel={formatVersionTime(selectedVersion.createdAt)}
                mode={diffMode}
                onModeChange={setDiffMode}
              />
            ) : (
            <>
            {!preview && (
              <div className="editor-toolbar" role="toolbar" aria-label="Formatting">
                <span className="editor-block-type">
                  <label className="sr-only" htmlFor="paragraph-style">Block type</label>
                  <select id="paragraph-style" onChange={(event) => {
                    formatBlock(event.target.value as 'paragraph' | 'heading' | 'subheading')
                    event.currentTarget.value = 'paragraph'
                  }}>
                    <option value="paragraph">Paragraph</option><option value="heading">Heading</option><option value="subheading">Subheading</option>
                  </select>
                  <ChevronDown aria-hidden="true" />
                </span>
                <span aria-hidden="true" className="editor-tool-sep" />
                <button type="button" title="Bold (Ctrl+B)" aria-label="Bold" onClick={() => formatSelection('**')} className="editor-tool"><b>B</b></button>
                <button type="button" title="Italic (Ctrl+I)" aria-label="Italic" onClick={() => formatSelection('*')} className="editor-tool"><i>I</i></button>
                <button type="button" title="Underline" aria-label="Underline" onClick={() => formatSelection('<u>', '</u>')} className="editor-tool"><u>U</u></button>
                <span aria-hidden="true" className="editor-tool-sep" />
                <button type="button" title="Align left" aria-label="Align left" aria-pressed={style.alignment === 'left'} onClick={() => setStyle((current) => ({ ...current, alignment: 'left' }))} className="editor-tool"><AlignLeft aria-hidden="true" /></button>
                <button type="button" title="Center text" aria-label="Center text" aria-pressed={style.alignment === 'center'} onClick={() => setStyle((current) => ({ ...current, alignment: 'center' }))} className="editor-tool"><AlignCenter aria-hidden="true" /></button>
                <span aria-hidden="true" className="editor-tool-sep" />
                <button type="button" title="Quote" onClick={() => addText('> ')} className="editor-tool">Quote</button>
                <button type="button" title="Bulleted list" onClick={() => addText('• ')} className="editor-tool">List</button>
                <button type="button" title="Scene break" aria-label="Scene break" onClick={() => addText('\n\n* * *\n\n')} className="editor-tool">⁂</button>
                <button type="button" title="Insert image URL" onClick={() => insertUrl('image')} className="editor-tool">Image</button>
                <button type="button" title="Insert link" onClick={() => insertUrl('link')} className="editor-tool">Link</button>
                <span aria-hidden="true" className="editor-tool-sep" />
                <button type="button" title="Undo" aria-label="Undo" disabled={historyIndexRef.current <= 0} onClick={() => {
                  historyIndexRef.current = Math.max(0, historyIndexRef.current - 1)
                  updateChapter({ body: historyRef.current[historyIndexRef.current] })
                }} className="editor-tool"><Undo2 aria-hidden="true" /></button>
                <button type="button" title="Redo" aria-label="Redo" disabled={historyIndexRef.current >= historyRef.current.length - 1} onClick={() => {
                  historyIndexRef.current = Math.min(historyRef.current.length - 1, historyIndexRef.current + 1)
                  updateChapter({ body: historyRef.current[historyIndexRef.current] })
                }} className="editor-tool"><Redo2 aria-hidden="true" /></button>
                <button type="button" title="Keyboard shortcuts" aria-label="Keyboard shortcuts" onClick={() => setShortcutsOpen(true)} className="editor-tool">?</button>
              </div>
            )}
            <Panel className={`editor-paper ${themeClasses[style.theme]} ${widthClasses[style.width]}`}>
              {preview ? (
                <article className={`min-h-[26rem] ${fontClasses[style.font]} ${spacingClasses[style.spacing]} ${style.alignment === 'center' ? 'text-center' : 'text-left'}`}>
                  {activeChapter?.headerImageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element -- a just-uploaded image from the creator's own storage
                    <img src={activeChapter.headerImageUrl} alt="" className="editor-header-image" />
                  )}
                  <h2 className="editor-title mb-5">{activeChapter?.title || 'Untitled chapter'}</h2>
                  {body.trim() ? renderChapterBody(body) : <p className="italic opacity-70">Dito magsisimula ang kuwento mo…</p>}
                  {activeChapter?.authorNote && <aside className="mt-8 border-t border-current/20 pt-5 text-sm"><strong>Author&apos;s note</strong><p className="mt-2 whitespace-pre-wrap">{activeChapter.authorNote}</p></aside>}
                </article>
              ) : (
                <>
                  {chapterExtras && (
                    activeChapter?.headerImageUrl ? (
                      <div className="editor-header-image-wrap">
                        {/* eslint-disable-next-line @next/next/no-img-element -- a just-uploaded image from the creator's own storage */}
                        <img src={activeChapter.headerImageUrl} alt="Chapter header image" className="editor-header-image" />
                        <div className="editor-header-image-actions">
                          <label htmlFor="chapter-header-image" className="editor-header-button">
                            {headerUploading ? <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ImagePlus aria-hidden="true" />}
                            Change
                          </label>
                          <button type="button" onClick={() => updateChapter({ headerImageUrl: undefined })} className="editor-header-button">
                            <X aria-hidden="true" /> Remove
                          </button>
                        </div>
                      </div>
                    ) : (
                      <label htmlFor="chapter-header-image" className="editor-header-add">
                        {headerUploading ? <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ImagePlus aria-hidden="true" />}
                        {headerUploading ? 'Uploading…' : 'Add header image'}
                      </label>
                    )
                  )}
                  {chapterExtras && (
                    <input
                      id="chapter-header-image"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={headerUploading}
                      onChange={(event) => {
                        void uploadHeaderImage(event.currentTarget.files?.[0])
                        event.currentTarget.value = ''
                      }}
                      className="sr-only"
                    />
                  )}
                  <label className="sr-only" htmlFor="chapter-title">Chapter title</label>
                  <input id="chapter-title" value={activeChapter?.title ?? ''} onChange={(event) => updateChapter({ title: event.target.value })} placeholder="Chapter title" className={`editor-title ${fontClasses[style.font]}`} />
                  <div aria-hidden="true" className="editor-title-bar" />
                  <textarea
                    ref={editorRef}
                    value={body}
                    onChange={(event) => replaceBody(event.target.value)}
                    placeholder="Dito magsimula ang kuwento mo…"
                    lang={languageCode(editor.language)}
                    spellCheck
                    className={`min-h-[24rem] w-full resize-none overflow-hidden bg-transparent ${fontClasses[style.font]} ${spacingClasses[style.spacing]} ${style.alignment === 'center' ? 'text-center' : 'text-left'}`}
                    style={{ fontSize: `${style.textSize}px` }}
                  />
                  <div className="editor-paper-note">
                    <div className="flow-label-row">
                      <label htmlFor="chapter-author-note" className="flow-label">Add an author&apos;s note</label>
                      <span id="chapter-author-note-count" className="flow-count">{(activeChapter?.authorNote ?? '').length}/2000</span>
                    </div>
                    <textarea
                      id="chapter-author-note"
                      value={activeChapter?.authorNote ?? ''}
                      maxLength={2000}
                      onChange={(event) => updateChapter({ authorNote: event.target.value })}
                      placeholder="Say hello to readers at the end of the chapter."
                      aria-describedby="chapter-author-note-count"
                      className="flow-input"
                    />
                  </div>
                </>
              )}
            </Panel>
            <footer className="editor-status">
              <span>{words} words · {minutes} min read</span>
              <span aria-hidden="true">·</span>
              <button type="button" onClick={() => setShortcutsOpen(true)} className="underline underline-offset-2">Keyboard shortcuts</button>
            </footer>
            </>
            )}
          </main>

          {showVersionPanel && activeChapter && (
            <VersionHistoryPanel
              chapterNumber={activeChapter.number}
              synced={Boolean(versionChapterId && versionStore.isSynced(versionStoryId, versionChapterId))}
              versions={versions}
              current={{ title: versionTitle, content: versionBody }}
              selectedId={selectedVersion?.id ?? null}
              onSelect={(id) => setSelectedVersionId((current) => (current === id ? null : id))}
              onClose={closeVersions}
              onRestore={() => setRestoreConfirm(true)}
              onSaveCurrent={() => void saveCurrentVersion()}
              onDelete={(id) => setVersionDelete({ id })}
              onDeleteAll={() => setVersionDelete('all')}
              busy={versionsBusy}
              closeRef={versionCloseRef}
            />
          )}

          {!style.focus && !showVersionPanel && (
            <aside
              className={`editor-side editor-side-right ${activeSheet === 'comfort' || activeSheet === 'publish' ? `editor-sheet editor-sheet-${activeSheet}` : ''}`}
              role={activeSheet === 'comfort' || activeSheet === 'publish' ? 'dialog' : undefined}
              aria-modal={activeSheet === 'comfort' || activeSheet === 'publish' ? true : undefined}
              aria-label={activeSheet === 'comfort' ? 'Reading comfort' : activeSheet === 'publish' ? 'Publishing' : 'Reading comfort and publishing'}
              onKeyDown={activeSheet === 'comfort' || activeSheet === 'publish' ? (event) => trapDialogKeys(event, closeSheet) : undefined}
            >
              {activeSheet === 'comfort' && sheetBar('reading comfort')}
              {activeSheet === 'publish' && sheetBar('publishing')}
              {(showComfort || activeSheet === 'comfort') && <div id="editor-comfort" className="contents"><Panel className="flow-card editor-side-card editor-comfort">
                <h2 className="studio-label editor-comfort-title"><ALargeSmall aria-hidden="true" /> Make it comfortable</h2>
                <div className="mt-3">
                  <p className="editor-option-label">Font</p>
                  <div className="editor-segments">
                    {(['serif', 'sans', 'dyslexic', 'mono'] as const).map((font) => styleButton(font, style.font, (value) => setStyle((current) => ({ ...current, font: value })), { serif: 'Serif', sans: 'Sans', dyslexic: 'Dyslexia-friendly', mono: 'Mono' }[font]))}
                  </div>
                </div>
                <label className="mt-4 block"><span className="editor-option-label">Text size</span>
                  <input type="range" min={14} max={28} value={style.textSize} onChange={(event) => setStyle((current) => ({ ...current, textSize: Number(event.target.value) }))} className="w-full" />
                  <span className="sr-only">{style.textSize} pixels</span>
                </label>
                <div className="mt-4">
                  <p className="editor-option-label">Line spacing</p>
                  <div className="editor-segments">
                    {(['snug', 'relaxed', 'airy'] as const).map((spacing) => styleButton(spacing, style.spacing, (value) => setStyle((current) => ({ ...current, spacing: value })), spacing))}
                  </div>
                </div>
                <div className="mt-4">
                  <p className="editor-option-label">Page width</p>
                  <div className="editor-segments">
                    {(['narrow', 'medium', 'wide'] as const).map((width) => styleButton(width, style.width, (value) => setStyle((current) => ({ ...current, width: value })), width))}
                  </div>
                </div>
                <div className="mt-4">
                  <p className="editor-option-label">Theme</p>
                  <div className="editor-swatches">
                    {(['paper', 'sepia', 'night', 'contrast'] as const).map((theme) => {
                      const label = { paper: 'Paper', sepia: 'Sepia', night: 'Night', contrast: 'High contrast' }[theme]
                      return (
                        <button
                          key={theme}
                          type="button"
                          aria-label={label}
                          aria-pressed={style.theme === theme}
                          onClick={() => setStyle((current) => ({ ...current, theme }))}
                          className={`editor-swatch ${themeClasses[theme]}`}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                </div>
                <div className="mt-4 flex flex-col gap-2 border-t border-border pt-3">
                  <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={style.focus} onChange={(event) => setStyle((current) => ({ ...current, focus: event.target.checked }))} /> <Focus className="size-4" /> Focus mode</label>
                  <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={style.typewriter} onChange={(event) => setStyle((current) => ({ ...current, typewriter: event.target.checked }))} /> Typewriter scrolling</label>
                  <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={style.autosave} onChange={(event) => setStyle((current) => ({ ...current, autosave: event.target.checked }))} /> Autosave every few seconds</label>
                </div>
                <div className="mt-4">
                  <p className="editor-option-label">Spellcheck</p>
                  <div className="editor-segments">
                    {(['Filipino', 'English'] as const).map((language) => (
                      <button key={language} type="button" aria-pressed={normalizeWorkLanguage(editor.language) === language} onClick={() => setEditor((current) => ({ ...current, language }))}>
                        {language}
                      </button>
                    ))}
                  </div>
                </div>
              </Panel></div>}
              <Panel className="studio-collab editor-publish">
                <InabelPattern id="editor-publishing-inabel" className="studio-collab-pattern" />
                <h2>Publishing</h2>
                <p>Your work is private until you publish it. You can keep editing after publication.</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => void save('Ongoing')} disabled={saving} className="studio-btn studio-btn-cream flow-btn flow-btn-small">Publish now</Button>
                  <Button type="button" onClick={() => void save('Draft')} disabled={saving} variant="outline" className="studio-btn flow-btn-cream-outline flow-btn flow-btn-small">Save draft</Button>
                </div>
                {chapterExtras && activeChapter && !isChapterScheduled(activeChapter) && (
                  <button
                    type="button"
                    onClick={() => setScheduleOpen((open) => !open)}
                    disabled={saving}
                    aria-expanded={scheduleOpen}
                    aria-controls="chapter-schedule"
                    className="editor-schedule-btn"
                  >
                    <Clock aria-hidden="true" /> Schedule…
                  </button>
                )}
                {chapterExtras && activeChapter && isChapterScheduled(activeChapter) && (
                  <div className="editor-schedule" role="status">
                    <p className="editor-schedule-when">
                      <Clock aria-hidden="true" />
                      Scheduled for {new Date(activeChapter.publishAt!).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                    </p>
                    <Button type="button" onClick={() => void save(editor.status, { publishAt: undefined })} disabled={saving} variant="outline" className="studio-btn flow-btn-cream-outline flow-btn flow-btn-small">
                      Cancel schedule
                    </Button>
                  </div>
                )}
                {chapterExtras && scheduleOpen && activeChapter && !isChapterScheduled(activeChapter) && (
                  <div id="chapter-schedule" className="editor-schedule">
                    <label htmlFor="chapter-publish-at" className="editor-schedule-label">Publish this chapter on</label>
                    <input
                      id="chapter-publish-at"
                      type="datetime-local"
                      value={scheduleValue}
                      onChange={(event) => setScheduleValue(event.target.value)}
                      aria-describedby="chapter-publish-at-hint"
                      className="editor-schedule-input"
                    />
                    <p id="chapter-publish-at-hint" className="editor-schedule-hint">If the story is still a draft, it goes live at this time too.</p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" onClick={scheduleChapter} disabled={saving || !scheduleValue} className="studio-btn studio-btn-cream flow-btn flow-btn-small">Schedule chapter</Button>
                      <Button type="button" onClick={() => setScheduleOpen(false)} variant="outline" className="studio-btn flow-btn-cream-outline flow-btn flow-btn-small">Cancel</Button>
                    </div>
                  </div>
                )}
              </Panel>
              {activeSheet === 'publish' && work && (
                <button type="button" onClick={() => { closeSheet(); setDeleteConfirm(true) }} className="editor-sheet-delete">
                  Delete story
                </button>
              )}
            </aside>
          )}
        </div>

        {activeSheet && <div aria-hidden="true" className="editor-sheet-backdrop" onClick={closeSheet} />}

        {isPhone && !style.focus && (
          <nav className="editor-tools" aria-label="Editor tools">
            <button type="button" onClick={(event) => openSheet('chapters', event.currentTarget)} aria-haspopup="dialog" aria-expanded={activeSheet === 'chapters'} className="editor-tools-item">
              <span aria-hidden="true" className="editor-tools-icon"><ListOrdered /></span>
              Chapters
            </button>
            <button type="button" onClick={(event) => openDetails(event.currentTarget)} aria-haspopup="dialog" aria-expanded={showDetails} className="editor-tools-item">
              <span aria-hidden="true" className="editor-tools-icon"><FileText /></span>
              Story details
            </button>
            <button type="button" onClick={(event) => openSheet('comfort', event.currentTarget)} aria-haspopup="dialog" aria-expanded={activeSheet === 'comfort'} className="editor-tools-item">
              <span aria-hidden="true" className="editor-tools-icon"><ALargeSmall /></span>
              Reading comfort
            </button>
            <button type="button" onClick={() => setPreview((value) => !value)} aria-pressed={preview} className="editor-tools-item">
              <span aria-hidden="true" className="editor-tools-icon"><Eye /></span>
              Preview as reader
            </button>
          </nav>
        )}
      </div>

      {isPhone && versionsOpen && activeChapter && (
        <>
          <div aria-hidden="true" className="editor-sheet-backdrop" onClick={closeVersions} />
          <VersionHistoryPanel
            sheet
            chapterNumber={activeChapter.number}
            synced={Boolean(versionChapterId && versionStore.isSynced(versionStoryId, versionChapterId))}
            versions={versions}
            current={{ title: versionTitle, content: versionBody }}
            selectedId={selectedVersion?.id ?? null}
            onSelect={setSelectedVersionId}
            onClose={closeVersions}
            onRestore={() => setRestoreConfirm(true)}
            onSaveCurrent={() => void saveCurrentVersion()}
            onDelete={(id) => setVersionDelete({ id })}
            onDeleteAll={() => setVersionDelete('all')}
            busy={versionsBusy}
            closeRef={versionCloseRef}
            onKeyDown={(event) => trapDialogKeys(event, closeVersions)}
          />
        </>
      )}

      {isPhone && versionsOpen && selectedVersion && (
        <div
          className="version-mobile"
          role="dialog"
          aria-modal="true"
          aria-label="Version history"
          onKeyDown={(event) => trapDialogKeys(event, () => setSelectedVersionId(null))}
        >
          <div className="version-mobile-bar">
            <button ref={versionBackRef} type="button" onClick={() => setSelectedVersionId(null)} className="version-mobile-back">
              <ArrowLeft aria-hidden="true" /> Back
            </button>
          </div>
          <div className="version-mobile-body">
            <ChapterDiffView
              key={selectedVersion.id}
              oldVersion={selectedVersion}
              newVersion={{ title: versionTitle, content: versionBody }}
              versionLabel={formatVersionTime(selectedVersion.createdAt)}
              mode="inline"
            />
          </div>
          <div className="version-mobile-foot">
            <Button type="button" disabled={versionsBusy} onClick={() => setRestoreConfirm(true)} className="studio-btn studio-btn-primary flow-btn">
              Restore this version
            </Button>
          </div>
        </div>
      )}

      {versionDelete && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[var(--sl-modal-scrim)] p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setVersionDelete(null) }}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-version-title"
            aria-describedby="delete-version-help"
            onKeyDown={(event) => trapDialogKeys(event, () => setVersionDelete(null))}
          >
            <Panel className="flow-dialog w-full max-w-sm">
              <h2 id="delete-version-title" className="font-serif text-xl font-bold">
                {versionDelete === 'all' ? 'Delete all versions of this chapter?' : 'Delete this version?'}
              </h2>
              <p id="delete-version-help" className="mt-2 text-sm text-muted-foreground">
                {versionDelete === 'all' ? 'Your current draft stays as it is. This cannot be undone.' : 'This cannot be undone.'}
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <Button type="button" variant="outline" autoFocus onClick={() => setVersionDelete(null)} className="studio-btn studio-btn-outline flow-btn">Cancel</Button>
                <Button type="button" variant="destructive" disabled={versionsBusy} onClick={() => void deleteVersions()} className="studio-btn flow-btn-danger-solid flow-btn">
                  {versionDelete === 'all' ? 'Delete all' : 'Delete'}
                </Button>
              </div>
            </Panel>
          </div>
        </div>
      )}

      {restoreConfirm && selectedVersion && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-[var(--sl-modal-scrim)] p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setRestoreConfirm(false) }}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="restore-version-title"
            aria-describedby="restore-version-help"
            onKeyDown={(event) => trapDialogKeys(event, () => setRestoreConfirm(false))}
          >
            <Panel className="flow-dialog w-full max-w-sm">
              <h2 id="restore-version-title" className="font-serif text-xl font-bold">Restore this version?</h2>
              <p id="restore-version-help" className="mt-2 text-sm text-muted-foreground">Restoring keeps your current draft as a new version first, so nothing is lost.</p>
              <div className="mt-5 flex justify-end gap-2">
                <Button type="button" variant="outline" autoFocus onClick={() => setRestoreConfirm(false)} className="studio-btn studio-btn-outline flow-btn">Cancel</Button>
                <Button type="button" disabled={versionsBusy} onClick={() => void restoreVersion()} className="studio-btn studio-btn-primary flow-btn">Restore this version</Button>
              </div>
            </Panel>
          </div>
        </div>
      )}

      {shortcutsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sl-modal-scrim)] p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setShortcutsOpen(false) }}>
          <Panel className="flow-dialog w-full max-w-md">
            <div className="flex items-center justify-between"><h2 className="font-serif text-2xl font-bold">Keyboard shortcuts</h2><button type="button" onClick={() => setShortcutsOpen(false)} aria-label="Close shortcuts" className="editor-round"><X className="size-4" /></button></div>
            <dl className="mt-4 flex flex-col gap-3 text-sm">
              <div className="flex justify-between gap-4"><dt>Bold</dt><dd>Ctrl / ⌘ + B</dd></div>
              <div className="flex justify-between gap-4"><dt>Italic</dt><dd>Ctrl / ⌘ + I</dd></div>
              <div className="flex justify-between gap-4"><dt>Save draft</dt><dd>Ctrl / ⌘ + S</dd></div>
              <div className="flex justify-between gap-4"><dt>Publish</dt><dd>Ctrl / ⌘ + Enter</dd></div>
            </dl>
          </Panel>
        </div>
      )}

      {showDetails && (
        <div className="modal-backdrop editor-details-backdrop" onClick={(event) => { if (event.target === event.currentTarget) closeDetails() }}>
          <section role="dialog" aria-modal="true" aria-labelledby="editor-details-title" onKeyDown={handleDetailsKeyDown} className="modal-card editor-details-dialog">
            <div className="banig-strip" aria-hidden="true" />
            <div className="modal-head editor-details-head">
              <h2 id="editor-details-title" className="sun-eyebrow"><SunOrMoon />Story details</h2>
              <button type="button" onClick={closeDetails} className="round-btn" aria-label="Close story details"><X className="size-5" /></button>
            </div>
            <div className="modal-body editor-details-body">
              <div className="editor-details-cover">
                <CoverImageField
                  imageUrl={editor.coverImageUrl}
                  pendingFile={coverFile}
                  onFileChange={setCoverFile}
                  onRemove={() => setEditor((current) => ({ ...current, coverImageUrl: '' }))}
                />
              </div>
              <div className="editor-details-fields">
                <label className="flow-label">Story title
                  <input ref={detailsTitleRef} value={editor.title} maxLength={160} onChange={(event) => setEditor((current) => ({ ...current, title: event.target.value }))} className="flow-input editor-details-title" />
                </label>
                <label className="flow-label">Blurb
                  <textarea value={editor.blurb} maxLength={500} onChange={(event) => setEditor((current) => ({ ...current, blurb: event.target.value }))} className="flow-input" />
                </label>
                <FieldSelect label="Genre" value={editor.genre} onChange={(genre) => setEditor((current) => ({ ...current, genre }))} options={['Choose genre', ...WORK_GENRES]} />
                <FieldSelect label="Language" value={editor.language} onChange={(language) => setEditor((current) => ({ ...current, language }))} options={[...WORK_LANGUAGES]} />
                <WorkMoodSelector selected={editor.moods ?? []} onChange={(moods) => setEditor((current) => ({ ...current, moods }))} />
                <FieldSelect label="Rating" value={editor.rating} onChange={(rating) => setEditor((current) => ({ ...current, rating }))} options={['All ages', 'Teen', 'Mature']} />
                <FieldSelect label="Publication status" value={editor.status} onChange={(status) => setEditor((current) => ({ ...current, status: status as Work['status'] }))} options={['Draft', 'Ongoing', 'Complete']} />
                <fieldset>
                  <legend className="flow-label">Content warnings</legend>
                  <div className="flow-chips flow-chips-small">
                    {WARNINGS.map((warning) => {
                      const checked = editor.contentWarnings.includes(warning)
                      return (
                        <button key={warning} type="button" aria-pressed={checked} onClick={() => setEditor((current) => ({ ...current, contentWarnings: checked ? current.contentWarnings.filter((item) => item !== warning) : [...current.contentWarnings, warning] }))} className="sl-chip sl-chip-accent">
                          {warning}
                        </button>
                      )
                    })}
                  </div>
                </fieldset>
              </div>
            </div>
          </section>
        </div>
      )}

      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sl-modal-scrim)] p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteConfirm(false) }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-story-title">
            <Panel className="flow-dialog w-full max-w-sm">
              <h2 id="delete-story-title" className="font-serif text-xl font-bold">Delete this story?</h2>
              <p className="mt-2 text-sm text-muted-foreground">Hindi na maibabalik ang “{work?.title}”.</p>
              <div className="mt-5 flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setDeleteConfirm(false)} className="studio-btn studio-btn-outline flow-btn">Cancel</Button>
                <Button type="button" variant="destructive" disabled={saving} onClick={() => void deleteWork()} className="studio-btn flow-btn-danger-solid flow-btn">Delete story</Button>
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
  )
}
