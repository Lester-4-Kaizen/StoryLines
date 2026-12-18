'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { getSupabaseClient } from '@/lib/supabase'
import { isSupabaseConfigured } from '@/lib/supabase/config'
import { deleteCreatorCoverByUrl } from '@/lib/creator-image-upload'
import { normalizeWorkLanguage } from '@/lib/work-taxonomy'
import type { ComicPage, Work } from '@/lib/types'

type WorksState = {
  works: Work[]
  hydrated: boolean
  loadError: string | null
  refreshWorks: () => Promise<void>
  // `draft` is temporary metadata for editor flows that do not yet have a saved work.
  draft: Partial<Work> | null
  setDraft: (draft: Partial<Work>) => void
  clearDraft: () => void
  addWork: (work: Omit<Work, 'id' | 'createdAt'>) => Promise<Work>
  updateWork: (id: string, patch: Partial<Work>) => Promise<void>
  deleteWork: (id: string) => Promise<void>
  reorderChapters: (id: string, fromIndex: number, toIndex: number) => Promise<void>
  /** False until migration 20261027002500 (chapter header images and scheduling) is applied */
  chapterExtras: boolean
}

const WorksContext = createContext<WorksState | null>(null)

function creatorWorksError(error: unknown) {
  if (typeof error !== 'object' || error === null) {
    return { message: String(error), code: '', details: '', hint: '' }
  }
  const read = (key: string) => key in error ? String(Reflect.get(error, key) ?? '') : ''
  return {
    message: read('message') || 'Unknown Supabase error',
    code: read('code'),
    details: read('details'),
    hint: read('hint'),
  }
}

function creatorWorksErrorMessage(error: unknown, stage: string) {
  const { message, code, details, hint } = creatorWorksError(error)
  if (message.toLowerCase().includes('refresh token') || code === 'refresh_token_not_found' || code === 'PGRST301') {
    return 'Your Supabase session is no longer valid. Sign out and sign in again, then reload your projects.'
  }
  if (code === '42501') {
    return 'Supabase denied access while loading your works. Apply the Creator Studio migrations 20261023000500, 20261023000700, 20261023000800, 20261023000900, and 20261023001100 in order, then refresh.'
  }
  if (code === 'PGRST204' || code === '42703' || code === '42P01' || code === 'PGRST205') {
    return 'The Creator Studio database schema is out of date. Apply migrations 20261023000500, 20261023000700, 20261023000800, 20261023000900, and 20261023001100 in order, then refresh.'
  }
  const description = [message, details, hint].filter(Boolean).join(' — ')
  return description === 'Unknown Supabase error' || !description
    ? `Could not load your works while ${stage}. Refresh the page and try again.`
    : description
}

// Chapter header images and scheduling need migration 20261027002500. Until it is
// applied, chapters load and save without those columns, and the editor hides both features.
let chapterExtrasAvailable = true
const CHAPTER_COLUMNS = 'id, work_id, chapter_number, title, body, author_note'

function isMissingColumnError(error: unknown) {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(Reflect.get(error, 'code')) : ''
  return code === '42703' || code === 'PGRST204'
}

/** Saved chapter ids of a work by chapter number; version history uses them right after a save */
export async function fetchChapterIds(workId: string) {
  const { data, error } = await getSupabaseClient()
    .from('creator_work_chapters')
    .select('id, chapter_number')
    .eq('work_id', workId)
  if (error) throw error
  return new Map((data ?? []).map((row) => [row.chapter_number as number, row.id as string]))
}

export function isChapterScheduled(chapter: { publishAt?: string }) {
  return Boolean(chapter.publishAt && Date.parse(chapter.publishAt) > Date.now())
}

function chapterRow(workId: string, chapter: NonNullable<Work['chapters']>[number], published: boolean) {
  const scheduled = isChapterScheduled(chapter)
  return {
    work_id: workId,
    chapter_number: chapter.number,
    title: chapter.title,
    body: chapter.body,
    author_note: chapter.authorNote ?? '',
    is_published: published && !scheduled,
    ...(chapterExtrasAvailable
      ? { header_image_url: chapter.headerImageUrl || null, publish_at: scheduled ? chapter.publishAt : null }
      : {}),
  }
}

// Saves a story's chapters in the order given. Saved chapters are matched by id, so a
// chapter that moved keeps its row, and with it its comments, reactions and reading
// progress. (work_id, chapter_number) is unique, so moved rows first get a temporary number.
const TEMPORARY_CHAPTER_OFFSET = 100000

async function renumberChapter(
  supabase: ReturnType<typeof getSupabaseClient>,
  workId: string,
  from: number,
  to: number,
) {
  const { data, error } = await supabase
    .from('creator_work_chapters')
    .update({ chapter_number: to })
    .eq('work_id', workId)
    .eq('chapter_number', from)
    .select('id')
  if (error) throw error
  if (!data?.length) throw new Error('Hindi ma-ayos ang mga kabanata. I-refresh ang pahina at subukan ulit.')
}

async function saveChapters(
  supabase: ReturnType<typeof getSupabaseClient>,
  workId: string,
  chapters: NonNullable<Work['chapters']>,
  published: boolean,
) {
  const { data: existing, error: lookupError } = await supabase
    .from('creator_work_chapters')
    .select('id, chapter_number')
    .eq('work_id', workId)
  if (lookupError) throw lookupError

  // Match each chapter to its saved row: by id, or by number for a chapter loaded
  // before ids were kept.
  const rowsById = new Map(existing.map((row) => [row.id as string, row.chapter_number as number]))
  const claimed = new Set<string>()
  const targets = chapters.map((chapter, index) => {
    let id = chapter.id && rowsById.has(chapter.id) ? chapter.id : undefined
    if (!id) {
      const byNumber = existing.find((row) => row.chapter_number === chapter.number && !chapters.some((other) => other.id === row.id))
      if (byNumber && !claimed.has(byNumber.id)) id = byNumber.id
    }
    if (id) claimed.add(id)
    return { id, to: index + 1 }
  })

  const deletedIds = existing.filter((row) => !claimed.has(row.id)).map((row) => row.id)
  if (deletedIds.length) {
    const { error } = await supabase.from('creator_work_chapters').delete().in('id', deletedIds)
    if (error) throw error
  }

  const moves = targets
    .filter((target): target is { id: string; to: number } => Boolean(target.id))
    .map((target) => ({ from: rowsById.get(target.id)!, to: target.to }))
    .filter((move) => move.from !== move.to)
  for (const move of moves) await renumberChapter(supabase, workId, move.from, TEMPORARY_CHAPTER_OFFSET + move.to)
  for (const move of moves) await renumberChapter(supabase, workId, TEMPORARY_CHAPTER_OFFSET + move.to, move.to)

  if (!chapters.length) return
  // No updated_at here: an upsert is an insert first, and signed-in users may only
  // update that column, not insert it, so sending it made every save fail.
  const { error } = await supabase.from('creator_work_chapters').upsert(
    chapters.map((chapter, index) => chapterRow(workId, { ...chapter, number: index + 1 }, published)),
    { onConflict: 'work_id,chapter_number' },
  )
  if (error) throw error
}

async function saveComicPages(
  supabase: ReturnType<typeof getSupabaseClient>,
  workId: string,
  pages: ComicPage[],
  published: boolean,
) {
  const { data: existing, error: lookupError } = await supabase
    .from('creator_comic_pages')
    .select('id, page_number')
    .eq('work_id', workId)
  if (lookupError) throw lookupError

  const retainedPageNumbers = pages.map((_, index) => index + 1)
  const deletedIds = existing.filter((page) => !retainedPageNumbers.includes(page.page_number)).map((page) => page.id)
  if (deletedIds.length) {
    const { error } = await supabase.from('creator_comic_pages').delete().in('id', deletedIds)
    if (error) throw error
  }
  if (!pages.length) return

  const { error } = await supabase.from('creator_comic_pages').upsert(
    pages.map((page, index) => ({
      work_id: workId,
      page_number: index + 1,
      image_id: page.imageId,
      image_url: page.imageUrl,
      alt_text: page.altText,
      transcript: page.transcript,
      is_published: published,
      updated_at: new Date().toISOString(),
    })),
    { onConflict: 'work_id,page_number' },
  )
  if (error) throw error
}

export function WorksProvider({ children }: { children: ReactNode }) {
  const [works, setWorks] = useState<Work[]>([])
  const [hydrated, setHydrated] = useState(false)
  const [chapterExtras, setChapterExtras] = useState(chapterExtrasAvailable)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [draft, setDraftState] = useState<Partial<Work> | null>(null)
  // Whose works are loaded: undefined until the first load finishes, null when signed out.
  // After that first load, refreshes run quietly, so open pages (like the chapter editor) stay mounted.
  const loadedUserRef = useRef<string | null | undefined>(undefined)

  const setDraft = (patch: Partial<Work>) => setDraftState((current) => ({ ...current, ...patch }))
  const clearDraft = () => setDraftState(null)

  const refreshWorks = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setWorks([])
      setLoadError('Hindi pa naka-configure ang creator database.')
      setHydrated(true)
      return
    }
    const quiet = loadedUserRef.current !== undefined
    if (!quiet) setHydrated(false)
    setLoadError(null)
    let stage = 'checking your sign-in'
    try {
      const supabase = getSupabaseClient()
      const { data: { session }, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const user = session?.user
      if (!user) {
        setWorks([])
        loadedUserRef.current = null
        setHydrated(true)
        return
      }
      stage = 'loading your projects'
      const { data: workRows, error: workError } = await supabase
        .from('creator_works')
        .select('id, author_id, title, type, synopsis, genre, moods, language, rating, content_warnings, status, cover_image_url, comic_reading_direction, comic_reader_background, comic_page_spacing, author_note, created_at')
        .eq('author_id', user.id)
        .order('updated_at', { ascending: false })
        .order('id', { ascending: false })
      if (workError) throw workError

      const storyIds = workRows.filter((work) => work.type === 'story').map((work) => work.id)
      stage = 'loading story chapters'
      const loadChapters = (columns: string) => supabase
        .from('creator_work_chapters')
        .select(columns)
        .in('work_id', storyIds)
        .order('chapter_number', { ascending: true })
        .returns<{
          id: string
          work_id: string
          chapter_number: number
          title: string
          body: string
          author_note: string | null
          header_image_url?: string | null
          publish_at?: string | null
        }[]>()
      let { data: chapterRows, error: chapterError } = storyIds.length
        ? await loadChapters(`${CHAPTER_COLUMNS}, header_image_url, publish_at`)
        : { data: [], error: null }
      if (chapterError && isMissingColumnError(chapterError)) {
        chapterExtrasAvailable = false
        ;({ data: chapterRows, error: chapterError } = await loadChapters(CHAPTER_COLUMNS))
      } else if (!chapterError && storyIds.length) {
        chapterExtrasAvailable = true
      }
      setChapterExtras(chapterExtrasAvailable)
      if (chapterError) throw chapterError
      chapterRows ??= []

      const comicIds = workRows.filter((work) => work.type === 'comic').map((work) => work.id)
      stage = 'loading comic pages'
      const { data: comicPageRows, error: comicPageError } = comicIds.length
        ? await supabase
          .from('creator_comic_pages')
          .select('id, work_id, page_number, image_id, image_url, alt_text, transcript')
          .in('work_id', comicIds)
          .order('page_number', { ascending: true })
        : { data: [], error: null }
      if (comicPageError) throw comicPageError
      const comicPagesByWork = new Map<string, ComicPage[]>()
      for (const page of comicPageRows) {
        const pages = comicPagesByWork.get(page.work_id) ?? []
        pages.push({
          id: page.id,
          imageId: page.image_id,
          imageUrl: page.image_url,
          altText: page.alt_text,
          transcript: page.transcript,
        })
        comicPagesByWork.set(page.work_id, pages)
      }

      const chaptersByWork = new Map<string, NonNullable<Work['chapters']>>()
      for (const chapter of chapterRows) {
        const chapters = chaptersByWork.get(chapter.work_id) ?? []
        chapters.push({
          id: chapter.id,
          number: chapter.chapter_number,
          title: chapter.title,
          body: chapter.body,
          authorNote: chapter.author_note ?? '',
          headerImageUrl: chapter.header_image_url ?? undefined,
          publishAt: chapter.publish_at ?? undefined,
        })
        chaptersByWork.set(chapter.work_id, chapters)
      }

      setWorks(workRows.map((work) => {
        const chapters = chaptersByWork.get(work.id) ?? []
        return {
          id: work.id,
          authorId: work.author_id,
          title: work.title,
          type: work.type as Work['type'],
          synopsis: work.synopsis,
          genre: work.genre ?? undefined,
          moods: work.moods ?? [],
          language: work.language ? normalizeWorkLanguage(work.language) : undefined,
          rating: work.rating ?? undefined,
          contentWarnings: work.content_warnings ?? [],
          comicReadingDirection: work.comic_reading_direction ?? 'vertical',
          comicReaderBackground: work.comic_reader_background ?? 'dark',
          comicPageSpacing: work.comic_page_spacing ?? 'small',
          authorNote: work.type === 'comic' ? work.author_note ?? '' : undefined,
          comicPages: comicPagesByWork.get(work.id) ?? [],
          status: work.status as Work['status'],
          coverImageUrl: work.cover_image_url ?? undefined,
          chapterTitle: chapters[0]?.title,
          chapterBody: chapters[0]?.body,
          chapters,
          createdAt: new Date(work.created_at).getTime(),
        }
      }))
      loadedUserRef.current = user.id
    } catch (error) {
      const details = creatorWorksError(error)
      console.warn('Could not load creator works', { stage, ...details })
      // A failed background refresh keeps the works already on screen
      if (!quiet) setLoadError(creatorWorksErrorMessage(error, stage))
    } finally {
      setHydrated(true)
    }
  }, [])

  useEffect(() => {
    if (!isSupabaseConfigured) {
      void refreshWorks()
      return
    }
    const supabase = getSupabaseClient()
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') return
      // Returning to the tab re-sends SIGNED_IN for the same person; only a different account needs a reload
      if ((session?.user?.id ?? null) === loadedUserRef.current) return
      window.setTimeout(() => void refreshWorks(), 0)
    })
    void refreshWorks()
    return () => subscription.unsubscribe()
  }, [refreshWorks])

  const addWork = async (work: Omit<Work, 'id' | 'createdAt'>) => {
    const supabase = getSupabaseClient()
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError) throw userError
    if (!user) throw new Error('Mag-log in ulit bago mag-save ng work.')

    const { data, error } = await supabase
      .from('creator_works')
      .insert({
        author_id: user.id,
        title: work.title,
        type: work.type,
        synopsis: work.synopsis ?? '',
        genre: work.genre ?? null,
        moods: work.moods ?? [],
        language: work.language ?? null,
        rating: work.rating ?? 'All ages',
        content_warnings: work.contentWarnings ?? [],
        cover_image_url: work.coverImageUrl ?? null,
        comic_reading_direction: work.comicReadingDirection ?? 'vertical',
        comic_reader_background: work.comicReaderBackground ?? 'dark',
        comic_page_spacing: work.comicPageSpacing ?? 'small',
        author_note: work.authorNote ?? '',
        status: work.status,
      })
      .select('id, created_at')
      .single()
    if (error) throw error

    const chapters = work.chapters ?? (work.type === 'story' && work.chapterTitle
      ? [{ number: 1, title: work.chapterTitle, body: work.chapterBody ?? '', authorNote: '' }]
      : [])
    if (work.type === 'story' && chapters.length) {
      const { error: chapterError } = await supabase.from('creator_work_chapters').insert(
        chapters.map((chapter) => chapterRow(data.id, chapter, work.status !== 'Draft')),
      )
      if (chapterError) {
        const { error: cleanupError } = await supabase.from('creator_works').delete().eq('id', data.id)
        if (cleanupError) console.error('Failed to clean up a story after chapter creation failed', cleanupError)
        throw chapterError
      }
    }
    if (work.type === 'comic' && work.comicPages?.length) {
      try {
        await saveComicPages(supabase, data.id, work.comicPages, work.status !== 'Draft')
      } catch (pageError) {
        const { error: cleanupError } = await supabase.from('creator_works').delete().eq('id', data.id)
        if (cleanupError) console.error('Failed to clean up a comic after page creation failed', cleanupError)
        throw pageError
      }
    }

    const newWork: Work = { ...work, authorId: user.id, id: data.id, createdAt: new Date(data.created_at).getTime() }
    setWorks((current) => [newWork, ...current])
    return newWork
  }

  const updateWork = async (id: string, patch: Partial<Work>) => {
    const supabase = getSupabaseClient()
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError) throw userError
    if (!user) throw new Error('Mag-log in ulit bago mag-update ng work.')

    const current = works.find((work) => work.id === id)
    if (!current) throw new Error('Hindi na makita ang work na ito.')
    if (current.authorId !== 'me' && current.authorId !== user.id) {
      throw new Error('Hindi mo puwedeng i-edit ang work ng ibang account.')
    }
    const updated = { ...current, ...patch }
    const { data: existing, error: lookupError } = await supabase
      .from('creator_works')
      .select('id')
      .eq('id', id)
      .maybeSingle()
    if (lookupError) throw lookupError
    const fields = {
      title: updated.title,
      synopsis: updated.synopsis ?? '',
      genre: updated.genre ?? null,
      moods: updated.moods ?? [],
      language: updated.language ?? null,
      rating: updated.rating ?? 'All ages',
      content_warnings: updated.contentWarnings ?? [],
      cover_image_url: updated.coverImageUrl ?? null,
      comic_reading_direction: updated.comicReadingDirection ?? 'vertical',
      comic_reader_background: updated.comicReaderBackground ?? 'dark',
      comic_page_spacing: updated.comicPageSpacing ?? 'small',
      author_note: updated.authorNote ?? '',
      status: updated.status,
      updated_at: new Date().toISOString(),
    }
    const publishAfterChapters = current.type === 'story'
      && current.status === 'Draft'
      && updated.status !== 'Draft'
    if (existing) {
      const { data, error } = await supabase
        .from('creator_works')
        .update(publishAfterChapters ? { ...fields, status: current.status } : fields)
        .eq('id', id)
        .eq('author_id', user.id)
        .select('id')
        .maybeSingle()
      if (error) throw error
      if (!data) throw new Error('Hindi ma-update ang work na ito. I-refresh ang pahina at subukan ulit.')
      if (current.type === 'story' && updated.chapters) {
        await saveChapters(supabase, id, updated.chapters, updated.status !== 'Draft')
      } else if (current.type === 'story' && current.status !== updated.status) {
        const { error: chapterError } = await supabase
          .from('creator_work_chapters')
          .update({ is_published: updated.status !== 'Draft', updated_at: new Date().toISOString() })
          .eq('work_id', id)
        if (chapterError) throw chapterError
      }
      if (publishAfterChapters) {
        const { data: publishedWork, error: publishError } = await supabase
          .from('creator_works')
          .update({ status: updated.status, updated_at: new Date().toISOString() })
          .eq('id', id)
          .eq('author_id', user.id)
          .select('id')
          .maybeSingle()
        if (publishError) throw publishError
        if (!publishedWork) throw new Error('Na-save ang chapters pero hindi na-publish ang story. I-refresh ang page at subukan ulit.')
      }
      if (current.type === 'comic' && updated.comicPages) {
        await saveComicPages(supabase, id, updated.comicPages, updated.status !== 'Draft')
      }
    } else {
      const { error } = await supabase.from('creator_works').insert({
        id,
        author_id: user.id,
        type: updated.type,
        ...fields,
      })
      if (error) throw error
    }

    setWorks((current) => current.map((work) => (work.id === id ? { ...work, ...patch, authorId: user.id } : work)))
  }

  // Moves one saved chapter to a new place. The saved rows keep their ids, so comments,
  // reactions and reading progress stay with the chapter they were written for.
  // (work_id, chapter_number) is unique, so every moved row first gets a temporary
  // number, then its final one.
  const reorderChapters = async (id: string, fromIndex: number, toIndex: number) => {
    const supabase = getSupabaseClient()
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError) throw userError
    if (!user) throw new Error('Mag-log in ulit bago ayusin ang mga kabanata.')
    const current = works.find((work) => work.id === id)
    if (!current) throw new Error('Hindi na makita ang work na ito.')
    if (current.authorId !== 'me' && current.authorId !== user.id) {
      throw new Error('Hindi mo puwedeng ayusin ang work ng ibang account.')
    }
    const chapters = current.chapters ?? []
    if (fromIndex === toIndex || !chapters[fromIndex] || toIndex < 0 || toIndex >= chapters.length) return

    const reordered = [...chapters]
    const [moved] = reordered.splice(fromIndex, 1)
    reordered.splice(toIndex, 0, moved)
    const changes = reordered
      .map((chapter, index) => ({ from: chapter.number, to: index + 1 }))
      .filter((change) => change.from !== change.to)
    try {
      for (const change of changes) await renumberChapter(supabase, id, change.from, TEMPORARY_CHAPTER_OFFSET + change.to)
      for (const change of changes) await renumberChapter(supabase, id, TEMPORARY_CHAPTER_OFFSET + change.to, change.to)
    } catch (error) {
      await refreshWorks()
      throw error
    }

    setWorks((list) => list.map((work) => (
      work.id === id
        ? { ...work, chapters: reordered.map((chapter, index) => ({ ...chapter, number: index + 1 })) }
        : work
    )))
  }

  const deleteWork = async (id: string) => {
    const supabase = getSupabaseClient()
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError) throw userError
    if (!user) throw new Error('Mag-log in ulit bago mag-delete ng work.')
    const current = works.find((work) => work.id === id)
    if (!current) throw new Error('Hindi na makita ang work na ito.')
    if (current.authorId !== 'me' && current.authorId !== user.id) {
      throw new Error('Hindi mo puwedeng i-delete ang work ng ibang account.')
    }
    const { data, error } = await supabase
      .from('creator_works')
      .delete()
      .eq('id', id)
      .eq('author_id', user.id)
      .select('id')
      .maybeSingle()
    if (error) throw error
    if (!data && current.authorId !== 'me') {
      throw new Error('Hindi ma-delete ang work na ito. I-refresh ang pahina at subukan ulit.')
    }
    setWorks((current) => current.filter((work) => work.id !== id))
    if (current.coverImageUrl) {
      try {
        await deleteCreatorCoverByUrl(current.coverImageUrl)
      } catch (cleanupError) {
        console.error('Work deleted, but its cover image could not be removed', cleanupError)
      }
    }
  }

  return (
    <WorksContext.Provider value={{ works, hydrated, loadError, refreshWorks, draft, setDraft, clearDraft, addWork, updateWork, deleteWork, reorderChapters, chapterExtras }}>
      {children}
    </WorksContext.Provider>
  )
}

export function useWorks() {
  const ctx = useContext(WorksContext)
  if (!ctx) throw new Error('useWorks must be used within a WorksProvider')
  return ctx
}