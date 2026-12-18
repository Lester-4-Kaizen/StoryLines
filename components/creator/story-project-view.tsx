'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowRight, BookOpen, ExternalLink, GripVertical, ImagePlus, PenLine, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CreatorFrame } from '@/components/shared/creator-frame'
import { CoverImageField } from '@/components/shared/cover-image-field'
import { FieldSelect } from '@/components/shared/field-select'
import { Panel } from '@/components/shared/panel'
import { StoryEditorView } from '@/components/creator/story-editor-view'
import { useSortableList } from '@/components/shared/use-sortable-list'
import { deleteCreatorCoverByUrl, uploadCreatorCover } from '@/lib/creator-image-upload'
import { getSupabaseClient } from '@/lib/supabase'
import { isChapterScheduled, useWorks } from '@/lib/works-store'
import { normalizeWorkLanguage, WORK_GENRES, WORK_LANGUAGES } from '@/lib/work-taxonomy'
import type { Route, Work } from '@/lib/types'

type ProjectTab = 'details' | 'contents' | 'notes'

export function StoryProjectView({ work, go }: { work: Work; go: (route: Route) => void }) {
  const router = useRouter()
  const { updateWork, deleteWork, reorderChapters } = useWorks()
  const [tab, setTab] = useState<ProjectTab>('contents')
  const [editingChapter, setEditingChapter] = useState<number | null>(null)
  const [title, setTitle] = useState(work.title)
  const [synopsis, setSynopsis] = useState(work.synopsis ?? '')
  const [genre, setGenre] = useState(work.genre ?? 'Select genre')
  const [language, setLanguage] = useState(normalizeWorkLanguage(work.language))
  const [rating, setRating] = useState(work.rating ?? 'All ages')
  const [coverImageUrl, setCoverImageUrl] = useState(work.coverImageUrl ?? '')
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [storyNotes, setStoryNotes] = useState(work.authorNote ?? '')
  const [saving, setSaving] = useState(false)
  const [loadingNotes, setLoadingNotes] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reordering, setReordering] = useState(false)
  const [reorderStatus, setReorderStatus] = useState('')
  // Shown right away while a reorder saves, so the rows don't jump back in between.
  const [pendingChapters, setPendingChapters] = useState<NonNullable<Work['chapters']> | null>(null)
  const chapters = pendingChapters ?? work.chapters ?? []
  const wordCount = chapters.reduce((total, chapter) => (
    total + (chapter.body.trim() ? chapter.body.trim().split(/\s+/).length : 0)
  ), 0)

  useEffect(() => {
    setTitle(work.title)
    setSynopsis(work.synopsis ?? '')
    setGenre(work.genre ?? 'Select genre')
    setLanguage(normalizeWorkLanguage(work.language))
    setRating(work.rating ?? 'All ages')
    setCoverImageUrl(work.coverImageUrl ?? '')
    setCoverFile(null)
    setStoryNotes(work.authorNote ?? '')
  }, [work])

  useEffect(() => {
    if (tab !== 'notes') return
    let active = true

    const loadNotes = async () => {
      setLoadingNotes(true)
      setError(null)
      try {
        const { data, error: notesError } = await getSupabaseClient()
          .from('creator_story_notes')
          .select('notes')
          .eq('work_id', work.id)
          .maybeSingle()
        if (notesError) throw notesError
        if (active) setStoryNotes(data?.notes ?? '')
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Hindi ma-load ang story notes.')
      } finally {
        if (active) setLoadingNotes(false)
      }
    }

    void loadNotes()
    return () => { active = false }
  }, [tab, work.id])

  const moveChapter = async (fromIndex: number, toIndex: number) => {
    if (reordering || fromIndex === toIndex || toIndex < 0 || toIndex >= chapters.length) return
    const name = chapters[fromIndex]?.title || `Untitled chapter ${fromIndex + 1}`
    const next = [...chapters]
    const [moved] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, moved)
    setPendingChapters(next)
    setReordering(true)
    setError(null)
    setReorderStatus('')
    try {
      await reorderChapters(work.id, fromIndex, toIndex)
      setReorderStatus(`${name} is now chapter ${toIndex + 1}.`)
    } catch (reorderError) {
      setError(reorderError instanceof Error ? reorderError.message : 'Hindi ma-ayos ang mga kabanata. Subukan ulit.')
    } finally {
      setPendingChapters(null)
      setReordering(false)
    }
  }

  const chapterKey = (chapter: NonNullable<Work['chapters']>[number]) => chapter.id ?? `chapter-${chapter.number}-${chapter.title}`
  const sortable = useSortableList({
    keys: chapters.map(chapterKey),
    onMove: (fromIndex, toIndex) => void moveChapter(fromIndex, toIndex),
    disabled: reordering,
  })

  const saveDetails = async () => {
    if (!title.trim()) {
      setError('Ilagay ang pamagat ng project bago i-save.')
      setTab('details')
      return
    }
    setSaving(true)
    setError(null)
    let uploadedCoverUrl: string | null = null
    try {
      const uploadedCover = coverFile ? await uploadCreatorCover(coverFile) : null
      uploadedCoverUrl = uploadedCover?.imageUrl ?? null
      const nextCoverUrl = uploadedCover?.imageUrl ?? (coverImageUrl.trim() || undefined)
      await updateWork(work.id, {
        title: title.trim(),
        synopsis,
        genre: genre === 'Select genre' ? undefined : genre,
        language,
        rating,
        coverImageUrl: nextCoverUrl,
      })
      setCoverFile(null)
      setCoverImageUrl(nextCoverUrl ?? '')
      if (work.coverImageUrl && work.coverImageUrl !== nextCoverUrl) {
        try {
          await deleteCreatorCoverByUrl(work.coverImageUrl)
        } catch (cleanupError) {
          console.error('Story details saved, but previous cover could not be removed', cleanupError)
          setError('Na-save ang details, pero hindi natanggal ang lumang cover image.')
        }
      }
    } catch (saveError) {
      if (uploadedCoverUrl) {
        try {
          await deleteCreatorCoverByUrl(uploadedCoverUrl)
        } catch (cleanupError) {
          console.error('Could not clean up an unsaved story cover image', cleanupError)
        }
      }
      setError(saveError instanceof Error ? saveError.message : 'Hindi na-save ang project details. Subukan ulit.')
    } finally {
      setSaving(false)
    }
  }

  const saveNotes = async () => {
    setSaving(true)
    setError(null)
    try {
      const supabase = getSupabaseClient()
      const { data: { user }, error: userError } = await supabase.auth.getUser()
      if (userError) throw userError
      if (!user || user.id !== work.authorId) throw new Error('Mag-log in sa account na gumawa ng story para i-save ang notes.')
      const { error: notesError } = await supabase
        .from('creator_story_notes')
        .upsert({
          work_id: work.id,
          author_id: user.id,
          notes: storyNotes,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'work_id' })
      if (notesError) throw notesError
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Hindi na-save ang story notes. Subukan ulit.')
    } finally {
      setSaving(false)
    }
  }

  const removeProject = async () => {
    setSaving(true)
    setError(null)
    try {
      await deleteWork(work.id)
      router.push('/create/works')
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Hindi na-delete ang project. Subukan ulit.')
      setSaving(false)
    }
  }

  if (editingChapter !== null) {
    return (
      <StoryEditorView
        go={go}
        work={work}
        initialChapterNumber={editingChapter}
        onBack={() => setEditingChapter(null)}
        onSaved={() => setEditingChapter(null)}
      />
    )
  }

  const tabs: { id: ProjectTab; label: string }[] = [
    { id: 'details', label: 'Story details' },
    { id: 'contents', label: 'Table of contents' },
    { id: 'notes', label: 'Story notes' },
  ]

  const statusPillClass = work.status === 'Draft'
    ? 'studio-pill-ongoing'
    : work.status === 'Complete' ? 'studio-pill-complete' : 'studio-pill-type'

  return (
    <CreatorFrame eyebrow="Creator studio / story project" title={work.title} go={go}>
      <Panel className="flow-card project-head">
        <div className="project-head-main">
          <div className="project-cover flow-woven">
            {work.coverImageUrl ? (
              <Image
                src={work.coverImageUrl}
                alt={`Cover for ${work.title}`}
                fill
                unoptimized
                sizes="168px"
                className="object-cover"
              />
            ) : (
              <div className="project-cover-empty">
                <ImagePlus className="size-8" aria-hidden="true" />
                <strong>No cover yet</strong>
                <p>Optional — puwedeng idagdag mamaya.</p>
              </div>
            )}
          </div>
          <div className="project-info">
            <p className="project-pills">
              <span className="sr-only">Project status</span>
              <span className={`studio-pill ${statusPillClass}`}>{work.status === 'Draft' ? 'Draft · private' : work.status}</span>
              <span className="studio-pill studio-pill-type">Story</span>
            </p>
            <dl className="project-counts">
              <div>
                <dt className="studio-label">{chapters.length === 1 ? 'chapter' : 'chapters'}</dt>
                <dd className="font-serif">{chapters.length}</dd>
              </div>
              <div>
                <dt className="studio-label">words</dt>
                <dd className="font-serif">{wordCount.toLocaleString()}</dd>
              </div>
            </dl>
            <div className="project-actions">
              <Button type="button" onClick={() => setEditingChapter(chapters.length + 1)} className="studio-btn studio-btn-primary flow-btn">
                <Plus data-icon="inline-start" /> New chapter
              </Button>
              <Button type="button" variant="outline" onClick={() => setTab('details')} className="studio-btn studio-btn-outline flow-btn">
                Edit story details
              </Button>
              <a href={`/works/${work.id}`} target="_blank" rel="noreferrer" className="project-link">
                View as reader <ExternalLink className="size-4" aria-hidden="true" />
              </a>
              <Button type="button" variant="destructive" onClick={() => setDeleteOpen(true)} className="studio-btn flow-btn-danger flow-btn-quiet flow-btn">
                <Trash2 data-icon="inline-start" /> Delete project
              </Button>
            </div>
          </div>
        </div>
        <div role="tablist" aria-label="Story project sections" className="project-tabs">
          {tabs.map((item) => (
            <button
              key={item.id}
              id={`story-project-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              aria-controls={`story-project-panel-${item.id}`}
              tabIndex={tab === item.id ? 0 : -1}
              onClick={() => { setTab(item.id); setError(null) }}
              onKeyDown={(event) => {
                const index = tabs.findIndex((candidate) => candidate.id === tab)
                let nextIndex = index
                if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length
                else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length
                else if (event.key === 'Home') nextIndex = 0
                else if (event.key === 'End') nextIndex = tabs.length - 1
                else return
                event.preventDefault()
                setTab(tabs[nextIndex].id)
                setError(null)
                event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus()
              }}
              className="project-tab"
            >
              {item.label}
            </button>
          ))}
        </div>
      </Panel>

      {error && <p role="alert" className="flow-alert">{error}</p>}

      {tab === 'details' && (
        <section id="story-project-panel-details" role="tabpanel" aria-labelledby="story-project-tab-details" className="project-panel project-details">
          <div aria-hidden="true" className="project-details-strip" />
          <div className="project-details-head">
            <h2 className="studio-card-title font-serif">Story details</h2>
            <p className="studio-card-text">These details help readers understand your project. Cover art is optional.</p>
          </div>
          <div className="project-details-body">
            <div className="project-details-cover">
              <CoverImageField imageUrl={coverImageUrl} pendingFile={coverFile} onFileChange={setCoverFile} onRemove={() => setCoverImageUrl('')} />
            </div>
            <div className="project-details-fields">
              <div>
                <label htmlFor="story-project-title" className="flow-label">
                  Project title <span className="flow-required">*</span>
                </label>
                <input
                  id="story-project-title"
                  value={title}
                  maxLength={160}
                  onChange={(event) => setTitle(event.target.value)}
                  aria-invalid={!title.trim()}
                  aria-describedby={!title.trim() ? 'story-project-title-error' : undefined}
                  className="flow-input project-details-title"
                />
                {!title.trim() && (
                  <p id="story-project-title-error" className="flow-error">
                    <AlertTriangle aria-hidden="true" />
                    Ilagay ang pamagat ng project bago i-save.
                  </p>
                )}
              </div>
              <div>
                <div className="flow-label-row">
                  <label htmlFor="story-project-description" className="flow-label">
                    Description <span className="flow-optional">(optional)</span>
                  </label>
                  <span id="story-project-description-count" className="flow-count">{synopsis.length}/500</span>
                </div>
                <textarea
                  id="story-project-description"
                  value={synopsis}
                  maxLength={500}
                  onChange={(event) => setSynopsis(event.target.value)}
                  aria-describedby="story-project-description-count"
                  className="flow-input"
                />
              </div>
              <div className="project-details-selects">
                <FieldSelect label="Genre" value={genre} onChange={setGenre} options={['Select genre', ...WORK_GENRES]} />
                <FieldSelect label="Language" value={language} onChange={setLanguage} options={[...WORK_LANGUAGES]} />
                <FieldSelect label="Rating" value={rating} onChange={setRating} options={['All ages', 'Teen', 'Mature']} />
              </div>
            </div>
          </div>
          <div className="project-details-bar">
            <Button type="button" disabled={saving || !title.trim()} onClick={() => void saveDetails()} className="studio-btn studio-btn-primary flow-btn">
              {saving ? 'Saving…' : 'Save details'} <ArrowRight data-icon="inline-end" />
            </Button>
          </div>
        </section>
      )}

      {tab === 'contents' && (
        <section id="story-project-panel-contents" role="tabpanel" aria-labelledby="story-project-tab-contents" className="project-panel">
          <div className="project-toc-head">
            <div>
              <h2 className="studio-card-title font-serif">Table of contents</h2>
              <p className="studio-card-text">Ayusin at ipagpatuloy ang mga kabanata ng project mo.</p>
            </div>
            {chapters.length > 1 && <p className="project-toc-hint" id="project-toc-hint">Drag to reorder</p>}
          </div>
          <p className="sr-only" aria-live="polite">{reorderStatus}</p>

          {chapters.length ? (
            <ol className="mt-5 flex flex-col gap-2.5">
              {chapters.map((chapter, index) => {
                const chapterWords = chapter.body.trim() ? chapter.body.trim().split(/\s+/).length : 0
                return (
                  <li
                    key={chapterKey(chapter)}
                    ref={sortable.itemRef(chapterKey(chapter))}
                    style={sortable.itemStyle(index)}
                    className={`project-chapter ${sortable.draggingIndex === index ? 'project-chapter-dragging' : ''}`}
                  >
                    {chapters.length > 1 && (
                      <button
                        type="button"
                        disabled={reordering}
                        {...sortable.handleProps(index)}
                        aria-label={`Move ${chapter.title || `Untitled chapter ${index + 1}`}. Chapter ${index + 1} of ${chapters.length}. Use the up and down arrow keys.`}
                        aria-describedby="project-toc-hint"
                        className="project-chapter-grip"
                      >
                        <GripVertical aria-hidden="true" />
                      </button>
                    )}
                    <button type="button" onClick={() => setEditingChapter(index + 1)} className="project-chapter-open">
                      <span className="project-chapter-number font-serif">{index + 1}</span>
                      <span className="min-w-0">
                        <span className="project-chapter-title">{chapter.title || `Untitled chapter ${index + 1}`}</span>
                        <span className="project-chapter-meta">{chapterWords.toLocaleString()} words</span>
                      </span>
                    </button>
                    <span className={`studio-pill ${isChapterScheduled(chapter) ? 'studio-pill-scheduled' : work.status === 'Draft' ? 'studio-pill-ongoing' : 'studio-pill-published'}`}>
                      {isChapterScheduled(chapter) ? 'Scheduled' : work.status === 'Draft' ? 'Draft' : 'Published'}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setEditingChapter(index + 1)}
                      aria-label={`Write ${chapter.title || `Untitled chapter ${index + 1}`}`}
                      className="studio-btn flow-btn-soft flow-btn flow-btn-small"
                    >
                      <PenLine data-icon="inline-start" /> Write
                    </Button>
                  </li>
                )
              })}
            </ol>
          ) : (
            <div className="project-empty">
              <span className="project-empty-icon">
                <BookOpen aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-serif">Wala pang kabanata</h3>
                <p>Gumawa ng unang kabanata. Maaari itong i-save bilang draft at dagdagan mamaya.</p>
              </div>
              <Button type="button" variant="outline" onClick={() => setEditingChapter(chapters.length + 1)} className="studio-btn studio-btn-dashed flow-btn">
                <Plus data-icon="inline-start" /> New chapter
              </Button>
            </div>
          )}
        </section>
      )}

      {tab === 'notes' && (
        <section id="story-project-panel-notes" role="tabpanel" aria-labelledby="story-project-tab-notes" className="project-panel flex flex-col gap-5">
          <div>
            <h2 className="studio-card-title font-serif">Story notes</h2>
            <p className="studio-card-text">Private notes para sa sarili mong reference. Readers cannot access these notes.</p>
          </div>
          <div>
            <label htmlFor="story-project-notes" className="flow-label">Project notes</label>
            <textarea
              id="story-project-notes"
              value={storyNotes}
              maxLength={10000}
              disabled={loadingNotes}
              onChange={(event) => setStoryNotes(event.target.value)}
              placeholder={loadingNotes ? 'Loading notes…' : 'Mga ideya, character details, o reminders…'}
              className="flow-input min-h-48"
            />
          </div>
          <div className="flow-row flow-row-end">
            <Button type="button" disabled={saving || loadingNotes} onClick={() => void saveNotes()} className="studio-btn studio-btn-primary flow-btn">
              {saving ? 'Saving…' : 'Save notes'} <ArrowRight data-icon="inline-end" />
            </Button>
          </div>
        </section>
      )}
      {deleteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--sl-modal-scrim)] p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setDeleteOpen(false) }}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="delete-story-project-title" className="flow-dialog w-full max-w-md">
            <h2 id="delete-story-project-title" className="font-serif text-xl font-bold">Delete this project?</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Permanent na mabubura ang “{work.title}” at lahat ng kabanata at private notes nito. Hindi ito maibabalik.</p>
            {error && <p role="alert" className="flow-alert mt-3">{error}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={saving} onClick={() => setDeleteOpen(false)} className="studio-btn studio-btn-outline flow-btn">Cancel</Button>
              <Button type="button" variant="destructive" disabled={saving} onClick={() => void removeProject()} className="studio-btn flow-btn-danger-solid flow-btn">
                {saving ? 'Deleting…' : 'Delete project'}
              </Button>
            </div>
          </section>
        </div>
      )}
    </CreatorFrame>
  )
}
