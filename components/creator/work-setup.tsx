'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CreateSteps } from '@/components/creator/create-steps'
import { CreatorFrame } from '@/components/shared/creator-frame'
import { CoverImageField } from '@/components/shared/cover-image-field'
import { FieldSelect } from '@/components/shared/field-select'
import { Panel } from '@/components/shared/panel'
import { WorkMoodSelector } from '@/components/shared/work-mood-selector'
import { useCommunity } from '@/lib/community-store'
import { deleteCreatorCoverByUrl, uploadCreatorCover } from '@/lib/creator-image-upload'
import { useWorks } from '@/lib/works-store'
import { normalizeWorkLanguage, WORK_GENRES, WORK_LANGUAGES } from '@/lib/work-taxonomy'
import type { Route } from '@/lib/types'

export function WorkSetup({
  type,
  go,
  children,
}: {
  type: 'Story' | 'Comic'
  go: (route: Route) => void
  children?: React.ReactNode
}) {
  const router = useRouter()
  const { addWork, draft, clearDraft } = useWorks()
  const { currentProfile } = useCommunity()
  const [title, setTitle] = useState(draft?.title ?? '')
  const [synopsis, setSynopsis] = useState(draft?.synopsis ?? '')
  const [genre, setGenre] = useState(draft?.genre ?? 'Select genre')
  const [moods, setMoods] = useState(draft?.moods ?? [])
  const [language, setLanguage] = useState(normalizeWorkLanguage(draft?.language))
  const [coverImageUrl, setCoverImageUrl] = useState(draft?.coverImageUrl ?? '')
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [rating, setRating] = useState(draft?.rating ?? 'All ages')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fields = (coverUrl: string) => ({
    title: title.trim() || `Untitled ${type}`,
    type: (type === 'Story' ? 'story' : 'comic') as 'story' | 'comic',
    synopsis,
    genre: genre === 'Select genre' ? undefined : genre,
    moods,
    language,
    rating,
    coverImageUrl: coverUrl.trim() || undefined,
  })

  const createProject = async (openProject: boolean) => {
    if (saving) return
    setSaving(true)
    setError(null)
    let uploadedCoverUrl: string | null = null
    try {
      const uploadedCover = coverFile ? await uploadCreatorCover(coverFile) : null
      uploadedCoverUrl = uploadedCover?.imageUrl ?? null
      const work = await addWork({ ...fields(uploadedCover?.imageUrl ?? coverImageUrl), authorId: 'me', status: 'Draft' })
      clearDraft()
      if (openProject) router.push(`/create/works/${work.id}`)
      else router.push('/create/works')
    } catch (saveError) {
      if (uploadedCoverUrl) {
        try {
          await deleteCreatorCoverByUrl(uploadedCoverUrl)
        } catch (cleanupError) {
          console.error('Could not clean up an unsaved cover image', cleanupError)
        }
      }
      setError(saveError instanceof Error ? saveError.message : 'Hindi nagawa ang project. Subukan ulit.')
    } finally {
      setSaving(false)
    }
  }

  const saveDraft = async () => {
    await createProject(false)
  }

  if (type === 'Comic') {
    return (
      <CreatorFrame eyebrow="Creator studio / comic setup" title="Comic projects are unavailable." go={go}>
        <Panel className="flow-card flow-sheet">
          <div aria-hidden="true" className="flow-sheet-band" />
          <div className="flow-sheet-body">
            <div role="status" className="flow-note">
              <AlertTriangle aria-hidden="true" />
              <div>
                <h2 className="text-base font-bold">Comic creation is temporarily unavailable</h2>
                <p className="mt-1">
                  StoryLines does not currently have image-hosting capacity for comic pages, so new comic projects are disabled for everyone. You can still create Story projects if your account has the Writer badge.
                </p>
              </div>
            </div>
            <Button type="button" onClick={() => go('/create/works/new')} className="studio-btn studio-btn-primary flow-btn self-start">
              Back to project types
            </Button>
          </div>
        </Panel>
      </CreatorFrame>
    )
  }

  return (
    <CreatorFrame eyebrow={`Creator studio / ${type.toLowerCase()} setup`} title={`Set up your ${type.toLowerCase()}.`} go={go}>
      <div className="create-flow create-flow-wide">
        <CreateSteps current={2} />
        <div className="setup-columns">
          <Panel className="flow-card flow-sheet">
            <div aria-hidden="true" className="flow-sheet-band" />
            <div className="flow-sheet-body">
              <div>
                <label htmlFor="work-title" className="flow-label">
                  Project title <span className="flow-required">*</span>
                </label>
                <input
                  id="work-title"
                  value={title}
                  maxLength={160}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`Untitled ${type} project`}
                  aria-invalid={!title.trim()}
                  aria-describedby={!title.trim() ? 'work-title-error' : undefined}
                  className="flow-input flow-input-title"
                />
                {!title.trim() && (
                  <p id="work-title-error" className="flow-error">
                    <AlertTriangle aria-hidden="true" />
                    Maglagay ng title bago magpatuloy.
                  </p>
                )}
              </div>
              <div>
                <div className="flow-label-row">
                  <label htmlFor="work-synopsis" className="flow-label">Synopsis</label>
                  <span id="synopsis-count" className="flow-count">{synopsis.length}/500</span>
                </div>
                <textarea
                  id="work-synopsis"
                  value={synopsis}
                  maxLength={500}
                  onChange={(e) => setSynopsis(e.target.value)}
                  aria-describedby="synopsis-count"
                  placeholder="Ano ang dapat malaman ng readers bago magsimula?"
                  className="flow-input"
                />
              </div>
              <div className="setup-selects">
                <FieldSelect label="Genre" value={genre} onChange={setGenre} options={['Select genre', ...WORK_GENRES]} />
                <FieldSelect label="Language" value={language} onChange={setLanguage} options={[...WORK_LANGUAGES]} />
                <FieldSelect label="Rating" value={rating} onChange={setRating} options={['All ages', 'Teen', 'Mature']} />
              </div>
              <WorkMoodSelector selected={moods} onChange={setMoods} />
              {error && <p role="alert" className="flow-alert">{error}</p>}
              {children}
              <div className="flow-row">
                <Button type="button" variant="outline" disabled={!title.trim() || saving} onClick={() => void saveDraft()} className="studio-btn studio-btn-outline flow-btn flow-btn-large">
                  {saving ? 'Creating…' : 'Save as draft'}
                </Button>
                <Button type="button" disabled={!title.trim() || saving} onClick={() => void createProject(true)} className="studio-btn studio-btn-primary flow-btn flow-btn-large">
                  {saving ? 'Creating project…' : 'Create project'} <ArrowRight data-icon="inline-end" />
                </Button>
              </div>
            </div>
          </Panel>
          <div className="flex flex-col gap-3">
            <p className="setup-preview-label">How readers will see it</p>
            <CoverImageField
              layout="card"
              title={title.trim() || `Untitled ${type} project`}
              authorName={currentProfile?.displayName}
              imageUrl={coverImageUrl}
              pendingFile={coverFile}
              onFileChange={setCoverFile}
              onRemove={() => setCoverImageUrl('')}
            />
            <p className="flow-hint">No cover? Readers see this generated title card instead.</p>
          </div>
        </div>
      </div>
    </CreatorFrame>
  )
}