'use client'

import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Bookmark, BookOpen, ChevronLeft, ChevronRight, Eye, Heart, LoaderCircle, MessageCircle, MoreHorizontal } from 'lucide-react'
import { Panel } from '@/components/shared/panel'
import { ChapterDiscussionPanel } from '@/components/shared/chapter-discussion-panel'
import { ChapterListButton } from '@/components/shared/chapter-list-button'
import { ContentReportMenuItem } from '@/components/shared/content-report-menu-item'
import { ProfileAvatar } from '@/components/shared/profile-avatar'
import { InabelPattern } from '@/components/shared/inabel-pattern'
import { SunOrMoon } from '@/components/shared/sun-or-moon'
import { TitleCover } from '@/components/shared/title-cover'
import { getSupabaseClient } from '@/lib/supabase'
import type { ReaderPageData } from '@/lib/reader-data'

// Where the open chapter starts on the page, and how far it scrolls
function measureChapter() {
  const article = document.getElementById('reader-panel-read')
  if (!article) return null
  const { top, height } = article.getBoundingClientRect()
  return { top: top + window.scrollY, length: Math.max(0, height - window.innerHeight) }
}

export function ReaderView({
  data,
  initialChapterSelected = false,
  initialDiscussionParagraphIndex,
}: {
  data: ReaderPageData
  initialChapterSelected?: boolean
  initialDiscussionParagraphIndex?: number
}) {
  const router = useRouter()
  const [storyTab, setStoryTab] = useState<'about' | 'contents' | 'read'>(initialChapterSelected && data.currentChapter ? 'read' : 'about')
  const [isSaved, setIsSaved] = useState(data.isSaved)
  const [saving, setSaving] = useState(false)
  const [liked, setLiked] = useState(data.likedByMe)
  const [likeCount, setLikeCount] = useState(data.likeCount)
  const [viewCount, setViewCount] = useState(data.viewCount)
  const [liking, setLiking] = useState(false)
  const [likeError, setLikeError] = useState<string | null>(null)
  const [engagementError, setEngagementError] = useState(data.engagementError)
  const [message, setMessage] = useState<string | null>(data.error)
  const [progressError, setProgressError] = useState<string | null>(data.chapterProgressError)
  const [chapterProgress, setChapterProgress] = useState(data.chapterProgress)
  // A ref, so saving the position never scrolls the page back while someone is reading
  const savedScrollProgress = useRef(data.savedScrollProgress)
  // Furthest point read in each chapter during this visit, from 0 (start) to 1 (end)
  const furthestRead = useRef<Record<string, number>>({})
  const [canContinueReading, setCanContinueReading] = useState(false)
  // Filled in directly while scrolling, so the page does not re-render
  const progressBar = useRef<HTMLSpanElement>(null)
  const [selectedDiscussion, setSelectedDiscussion] = useState<{ index: number; text: string } | null>(null)
  const [paragraphCommentCounts, setParagraphCommentCounts] = useState<Record<number, number>>({})
  const [paragraphCommentCountsChapterId, setParagraphCommentCountsChapterId] = useState<string | null>(null)
  const [paragraphCommentCountError, setParagraphCommentCountError] = useState<string | null>(null)
  const [comicIndex, setComicIndex] = useState(0)
  const completionInFlight = useRef(new Set<string>())
  const scrollSaveTimer = useRef<number | null>(null)
  const discussionPressTimer = useRef<number | null>(null)
  const discussionPointerType = useRef<string | null>(null)

  useEffect(() => {
    setIsSaved(data.isSaved)
    setLiked(data.likedByMe)
    setLikeCount(data.likeCount)
    setViewCount(data.viewCount)
    setEngagementError(data.engagementError)
    setMessage(data.error)
    setChapterProgress(data.chapterProgress)
    setProgressError(data.chapterProgressError)
    savedScrollProgress.current = data.savedScrollProgress
    setSelectedDiscussion(null)
  }, [data.isSaved, data.likedByMe, data.likeCount, data.viewCount, data.engagementError, data.error, data.chapterProgress, data.chapterProgressError, data.savedScrollProgress])

  useEffect(() => {
    setStoryTab(initialChapterSelected && data.currentChapter ? 'read' : 'about')
  }, [data.work?.id, data.currentChapter?.id, initialChapterSelected])

  useEffect(() => {
    if (!data.currentChapter || storyTab !== 'read') {
      window.scrollTo({ top: 0 })
      return
    }
    let frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(() => {
        const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight
        window.scrollTo({ top: scrollableHeight * savedScrollProgress.current, behavior: 'instant' })
      })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [data.currentChapter?.id, storyTab])

  useEffect(() => {
    const chapterId = data.currentChapter?.id
    if (!chapterId || storyTab !== 'read') return
    const trackFurthestRead = () => {
      const chapter = measureChapter()
      if (!chapter) return
      const position = chapter.length > 0
        ? Math.min(1, Math.max(0, (window.scrollY - chapter.top) / chapter.length))
        : 0
      if (progressBar.current) {
        progressBar.current.style.transform = `scaleX(${chapter.length > 0 ? position : 1})`
      }
      const furthest = Math.max(furthestRead.current[chapterId] ?? 0, position)
      furthestRead.current[chapterId] = furthest
      // Offer the way back only when it is more than half a screen away
      setCanContinueReading((furthest - position) * chapter.length > window.innerHeight / 2)
    }
    trackFurthestRead()
    window.addEventListener('scroll', trackFurthestRead, { passive: true })
    window.addEventListener('resize', trackFurthestRead)
    return () => {
      window.removeEventListener('scroll', trackFurthestRead)
      window.removeEventListener('resize', trackFurthestRead)
    }
  }, [data.currentChapter?.id, storyTab])

  useEffect(() => () => {
    if (discussionPressTimer.current !== null) {
      window.clearTimeout(discussionPressTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!data.currentUserId || !data.work) return
    const workId = data.work.id
    let active = true
    void (async () => {
      try {
        const { data: recorded, error } = await getSupabaseClient()
          .rpc('record_creator_work_view', { p_work_id: workId })
        if (!active) return
        if (error) {
          setEngagementError('View tracking is unavailable. Apply migration 20261025001000_work_engagement_and_rankings.sql in Supabase.')
          return
        }
        if (recorded) setViewCount((count) => count + 1)
      } catch {
        if (active) setEngagementError('Could not record this view. Check your connection and try again.')
      }
    })()
    return () => {
      active = false
    }
  }, [data.currentUserId, data.work])

  useEffect(() => {
    const userId = data.currentUserId
    const work = data.work
    const chapter = data.currentChapter
    if (!userId || !work || !chapter || work.type !== 'story') return
    let active = true
    const supabase = getSupabaseClient()
    void (async () => {
      const { error: libraryError } = await supabase.from('library_reading_progress').upsert({
        user_id: userId,
        work_id: work.id,
        chapter_id: chapter.id,
        last_read_at: new Date().toISOString(),
      }, { onConflict: 'user_id,work_id' })
      if (libraryError) {
        if (active) setProgressError('Hindi na-save ang reading history mo. Tiyaking nailapat ang 20261023000700_library_and_reader.sql at naka-log in ka sa Supabase.')
        return
      }

      const { data: recorded, error } = await supabase.rpc('record_my_chapter_reading_progress', {
        p_chapter_id: chapter.id,
        p_completed: false,
      })
      if (!active) return
      if (error) {
        setProgressError('Chapter status is unavailable. Apply migration 20261025001100_chapter_reading_completion.sql in Supabase.')
        return
      }
      const status = recorded?.[0]?.status
      if (status === 'in_progress' || status === 'completed') {
        setChapterProgress((current) => current[chapter.id] === 'completed'
          ? current
          : { ...current, [chapter.id]: status })
        setProgressError(null)
      }
    })()
    return () => {
      active = false
    }
  }, [data.currentChapter, data.currentUserId, data.work])

  useEffect(() => {
    const chapterId = data.currentChapter?.id
    if (!chapterId || data.work?.type !== 'story') return
    let active = true
    const loadCommentCounts = async () => {
      const { data: rows, error } = await getSupabaseClient()
        .rpc('get_creator_chapter_paragraph_comment_counts', { p_chapter_id: chapterId })
      if (error) throw error
      if (!active) return
      const counts: Record<number, number> = {}
      for (const row of rows ?? []) counts[row.paragraph_index] = Number(row.comment_count)
      setParagraphCommentCounts(counts)
      setParagraphCommentCountsChapterId(chapterId)
      setParagraphCommentCountError(null)
    }
    const refreshCounts = () => {
      void loadCommentCounts().catch((countError: unknown) => {
        if (active) {
          console.error('Could not load paragraph discussion counts', countError)
          setParagraphCommentCountError('Paragraph discussion counts are unavailable. Apply migration 20261027002000_paragraph_discussion_comment_counts.sql in Supabase.')
        }
      })
    }
    refreshCounts()
    const interval = window.setInterval(refreshCounts, 30_000)
    window.addEventListener('focus', refreshCounts)
    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('focus', refreshCounts)
    }
  }, [data.currentChapter?.id, data.work?.type])

  useEffect(() => {
    const userId = data.currentUserId
    const work = data.work
    const chapter = data.currentChapter
    if (!userId || !work || !chapter || work.type !== 'story' || storyTab !== 'read') return

    const savePosition = () => {
      if (scrollSaveTimer.current !== null) window.clearTimeout(scrollSaveTimer.current)
      scrollSaveTimer.current = window.setTimeout(() => {
        const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight
        const position = scrollableHeight > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollableHeight)) : 0
        void (async () => {
          try {
            const { data: saved, error } = await getSupabaseClient()
              .from('library_reading_progress')
              .update({ scroll_progress: position, last_read_at: new Date().toISOString() })
              .eq('user_id', userId)
              .eq('work_id', work.id)
              .eq('chapter_id', chapter.id)
              .select('chapter_id')
              .maybeSingle()
            if (error) throw error
            if (!saved) return
            savedScrollProgress.current = position
            setProgressError(null)
          } catch {
            setProgressError('Could not save your reading position. Check your connection and try again.')
          }
        })()
      }, 900)
    }
    window.addEventListener('scroll', savePosition, { passive: true })
    return () => {
      window.removeEventListener('scroll', savePosition)
      if (scrollSaveTimer.current !== null) window.clearTimeout(scrollSaveTimer.current)
    }
  }, [data.currentChapter, data.currentUserId, data.work, storyTab])

  const toggleSaved = async () => {
    if (!data.work) return
    if (!data.currentUserId) {
      const next = `/works/${data.work.id}?chapter=${data.currentChapter?.number ?? 1}`
      router.push(`/login?next=${encodeURIComponent(next)}`)
      return
    }
    const wasSaved = isSaved
    setIsSaved(!wasSaved)
    setSaving(true)
    setMessage(null)
    try {
      const supabase = getSupabaseClient()
      const result = wasSaved
        ? await supabase.from('library_saved_works').delete().eq('user_id', data.currentUserId).eq('work_id', data.work.id)
        : await supabase.from('library_saved_works').insert({ user_id: data.currentUserId, work_id: data.work.id })
      if (result.error) throw result.error
    } catch (error) {
      setIsSaved(wasSaved)
      setMessage(error instanceof Error ? error.message : 'Hindi ma-update ang library mo.')
    } finally {
      setSaving(false)
    }
  }

  const toggleLike = async () => {
    if (!data.work) return
    if (!data.currentUserId) {
      const next = `/works/${data.work.id}?chapter=${data.currentChapter?.number ?? 1}`
      router.push(`/login?next=${encodeURIComponent(next)}`)
      return
    }

    setLiking(true)
    setLikeError(null)
    try {
      const { data: result, error } = await getSupabaseClient().rpc('toggle_creator_work_like', {
        p_work_id: data.work.id,
        p_liked: !liked,
      })
      if (error) throw error
      const updated = result?.[0]
      if (!updated) throw new Error('Supabase did not return the updated like count.')
      setLiked(Boolean(updated.liked))
      setLikeCount(Number(updated.like_count))
    } catch (error) {
      setLikeError(error instanceof Error ? error.message : 'Could not update your like. Please try again.')
    } finally {
      setLiking(false)
    }
  }

  useEffect(() => {
    if (!initialChapterSelected || initialDiscussionParagraphIndex === undefined) return
    const paragraph = (data.currentChapter?.body ?? '')
      .split(/\r?\n+/)
      .map((text) => text.trim())
      .filter(Boolean)[initialDiscussionParagraphIndex]
    if (paragraph) setSelectedDiscussion({ index: initialDiscussionParagraphIndex, text: paragraph })
  }, [data.currentChapter?.body, initialChapterSelected, initialDiscussionParagraphIndex])

  if (!data.work) {
    return (
      <div role="alert" className="sl-page">
        <Panel className="mx-auto max-w-3xl p-6">
          <h1 className="font-serif text-2xl font-bold">Hindi maipakita ang gawa</h1>
          <p className="mt-2 text-sm text-muted-foreground">{message ?? 'Hindi makita ang nailathalang gawa na ito.'}</p>
          <button type="button" onClick={() => router.refresh()} className="mt-4 min-h-11 rounded-full bg-accent px-4 text-sm font-bold text-accent-foreground">
            Subukan ulit
          </button>
        </Panel>
      </div>
    )
  }

  const chapterIndex = data.currentChapter
    ? data.chapters.findIndex((chapter) => chapter.number === data.currentChapter?.number)
    : -1
  const workId = data.work.id
  const previousChapter = chapterIndex > 0 ? data.chapters[chapterIndex - 1] : null
  const nextChapter = chapterIndex >= 0 ? data.chapters[chapterIndex + 1] : null
  const storyTabs: { id: 'about' | 'contents'; label: string }[] = [
    { id: 'about', label: 'About' },
    { id: 'contents', label: 'Table of Contents' },
  ]
  const comicPages = data.comicReadingDirection === 'rtl' ? [...data.comicPages].reverse() : data.comicPages
  const readerBackground = {
    dark: 'bg-stone-950 text-stone-100',
    light: 'bg-white text-stone-900',
    paper: 'bg-[#f1e3cb] text-[#4b3325]',
  }[data.comicReaderBackground]
  const pageSpacing = {
    none: 'gap-0',
    small: 'gap-2',
    large: 'gap-6',
  }[data.comicPageSpacing]
  const chapterParagraphs = data.currentChapter?.body
    .split(/\r?\n+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean) ?? []

  const openDiscussion = (index: number, text: string) => {
    setSelectedDiscussion((current) => current?.index === index ? null : { index, text })
  }
  const clearDiscussionPress = () => {
    if (discussionPressTimer.current !== null) {
      window.clearTimeout(discussionPressTimer.current)
      discussionPressTimer.current = null
    }
  }
  const beginParagraphPress = (event: React.PointerEvent<HTMLElement>, index: number, text: string) => {
    discussionPointerType.current = event.pointerType
    if (event.pointerType !== 'touch' || (event.target instanceof Element && event.target.closest('button'))) return
    clearDiscussionPress()
    discussionPressTimer.current = window.setTimeout(() => {
      setSelectedDiscussion({ index, text })
      discussionPressTimer.current = null
    }, 550)
  }
  const isWorkOverview = storyTab !== 'read'
  const chooseChapter = () => {
    if (storyTab !== 'contents') {
      setStoryTab('contents')
      return
    }
    // The list is already open, so bring it into view
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById('reader-panel-contents')?.scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth' })
  }

  return (
    <div className={`sl-page reader-page ${isWorkOverview ? '' : 'reader-page-chapter'}`}>
      <Link href="/browse" className="reader-back">
        <ChevronLeft aria-hidden="true" />
        Browse
      </Link>

      {!isWorkOverview && data.currentChapter && (
        <div className="reader-topbar">
          <button type="button" onClick={() => setStoryTab('contents')} className="reader-topbar-back">
            <ChevronLeft aria-hidden="true" />
            Back to chapters
          </button>
          <span className="reader-topbar-title">
            {data.work.title} · Chapter {chapterIndex + 1} of {data.chapters.length}
          </span>
          <span className="reader-topbar-progress" aria-hidden="true">
            <span ref={progressBar} />
          </span>
        </div>
      )}

      <div className={`reader-card ${isWorkOverview ? 'reader-head' : 'reader-bar'}`}>
        {isWorkOverview && (
          <div className="reader-head-pattern" aria-hidden="true">
            <InabelPattern id="reader-inabel" className="size-full" />
          </div>
        )}
        <div className="reader-head-body">
          {isWorkOverview ? (
            <aside className="reader-aside">
              <div className="reader-cover">
                {data.work.coverImageUrl
                  ? <Image src={data.work.coverImageUrl} alt={`Cover for ${data.work.title}`} fill sizes="240px" className="object-cover" unoptimized />
                  : <TitleCover title={data.work.title} authorName={data.work.authorName} />}
              </div>
              <dl className="reader-stats">
                <div>
                  <dt>Chapters</dt>
                  <dd className="font-serif">{data.chapters.length}</dd>
                </div>
                <div>
                  <dt>Views</dt>
                  <dd className="font-serif">{viewCount.toLocaleString()}</dd>
                </div>
                <div className="reader-stat-liked">
                  <dt>Liked</dt>
                  <dd className="font-serif">{likeCount.toLocaleString()}</dd>
                </div>
              </dl>
            </aside>
          ) : (
            <div className="reader-cover">
              {data.work.coverImageUrl
                ? <Image src={data.work.coverImageUrl} alt={`Cover for ${data.work.title}`} fill sizes="64px" className="object-cover" unoptimized />
                : <TitleCover title={data.work.title} authorName={data.work.authorName} />}
            </div>
          )}
          <div className="reader-info">
            <div className="reader-intro">
              <p className="reader-eyebrow">
                <SunOrMoon />
                {data.work.type === 'story' ? 'Story' : 'Comic'} · {data.work.status}
              </p>
              <h1 className="reader-title font-serif">{data.work.title}</h1>
              <div className="reader-byline">
                {isWorkOverview && (
                  <ProfileAvatar src={data.work.authorAvatarUrl} name={data.work.authorName} className="reader-author-avatar" imageSizes="32px" />
                )}
                <Link href={`/profile/${encodeURIComponent(data.work.authorId)}`}>
                  by {data.work.authorName}{data.work.authorUsername ? ` · @${data.work.authorUsername}` : ''}
                </Link>
                {!isWorkOverview && <p>{[data.work.genre, data.work.language].filter(Boolean).join(' · ')}</p>}
              </div>
            </div>
            {isWorkOverview && (
              <div className="reader-pills">
                {data.work.genre && <span className="reader-pill reader-pill-genre">{data.work.genre}</span>}
                {data.work.language && <span className="reader-pill reader-pill-language">{data.work.language}</span>}
                <span className="reader-pill reader-pill-status">{data.work.status}</span>
              </div>
            )}
            <div className="reader-actions">
              <button
                type="button"
                onClick={() => void toggleLike()}
                disabled={liking || data.currentUserId === data.work.authorId}
                aria-pressed={liked}
                title={data.currentUserId === data.work.authorId ? 'Creators cannot like their own work' : undefined}
                className="reader-action reader-like"
              >
                {liking ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Heart className={`size-4 ${liked ? 'fill-current' : ''}`} aria-hidden="true" />}
                {liked ? 'Liked' : 'Like'} · {likeCount.toLocaleString()}
              </button>
              {data.currentUserId === data.work.authorId && (
                <span className="text-xs text-muted-foreground">Creators cannot like their own work.</span>
              )}
              <button
                type="button"
                onClick={() => void toggleSaved()}
                disabled={saving}
                aria-pressed={isSaved}
                className="reader-action reader-save"
              >
                {saving ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <Bookmark className={`size-4 ${isSaved ? 'fill-current' : ''}`} aria-hidden="true" />}
                {isSaved ? 'Saved to library' : 'Add to library'}
              </button>
              <span className="reader-views" aria-label={`${viewCount.toLocaleString()} views`}>
                <Eye aria-hidden="true" />
                {viewCount.toLocaleString()} views
              </span>
            </div>
            {data.work.type === 'story' && isWorkOverview && data.currentChapter && (
              <button type="button" onClick={chooseChapter} className="studio-btn studio-btn-primary reader-choose">
                <BookOpen aria-hidden="true" />
                Choose a chapter
              </button>
            )}
          </div>
          {data.currentUserId !== data.work.authorId && (
            <details className="reader-menu group relative shrink-0">
              <summary className="reader-more" aria-label="Work actions">
                <MoreHorizontal className="size-5" />
              </summary>
              <div role="menu" aria-label="Work actions" className="absolute right-0 z-20 mt-1 min-w-48 rounded-xl border border-border bg-card p-1 shadow-lg">
                <ContentReportMenuItem
                  targetType="work"
                  targetId={data.work.id}
                  reportedUserId={data.work.authorId}
                  reportedName={data.work.authorName}
                  reportedUsername={data.work.authorUsername}
                  currentUserId={data.currentUserId}
                  contentLabel={data.work.type === 'comic' ? 'comic' : 'story'}
                />
              </div>
            </details>
          )}
        </div>

        {data.work.type === 'story' && storyTab !== 'read' && (
          <div role="tablist" aria-label="Story information" className="reader-tabs">
            {storyTabs.map((tab, index) => (
              <button
                key={tab.id}
                id={`reader-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={storyTab === tab.id}
                aria-controls={`reader-panel-${tab.id}`}
                tabIndex={storyTab === tab.id ? 0 : -1}
                onClick={() => setStoryTab(tab.id)}
                onKeyDown={(event) => {
                  let nextIndex = index
                  if (event.key === 'ArrowRight') nextIndex = (index + 1) % storyTabs.length
                  else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + storyTabs.length) % storyTabs.length
                  else if (event.key === 'Home') nextIndex = 0
                  else if (event.key === 'End') nextIndex = storyTabs.length - 1
                  else return
                  event.preventDefault()
                  setStoryTab(storyTabs[nextIndex].id)
                  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus()
                }}
                className="reader-tab"
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {(message || likeError || engagementError || progressError) && (
        <div className="reader-alerts">
          {message && <p role="alert" className="reader-alert">{message}</p>}
          {likeError && <p role="alert" className="reader-alert">{likeError}</p>}
          {engagementError && <p role="status" className="reader-notice">{engagementError}</p>}
          {progressError && <p role="status" className="reader-notice">{progressError}</p>}
        </div>
      )}

      <div className={`reader-content ${data.work.type === 'story' && isWorkOverview && data.chapters.length === 0 ? 'reader-content-split' : ''}`}>
        {data.work.type === 'story' && storyTab === 'about' && (
          <section id="reader-panel-about" role="tabpanel" aria-labelledby="reader-tab-about" className="reader-card reader-panel">
            <h2 className="reader-heading font-serif">Synopsis</h2>
            <p className="reader-synopsis font-serif">{data.work.synopsis || 'Wala pang synopsis para sa story na ito.'}</p>
          </section>
        )}

        {data.work.type === 'story' && storyTab === 'contents' && (
          <section id="reader-panel-contents" role="tabpanel" aria-labelledby="reader-tab-contents" className="reader-card reader-panel">
            <div className="reader-contents-header">
              <h2 className="reader-heading font-serif">Table of Contents</h2>
              <span>{data.chapters.length} {data.chapters.length === 1 ? 'chapter' : 'chapters'}</span>
            </div>
            {data.chapters.length ? (
              <ol className="reader-chapters">
                {data.chapters.map((chapter) => (
                  <li key={chapter.id}>
                    <Link href={`/works/${workId}?chapter=${chapter.number}`} onClick={() => setStoryTab('read')} className="project-chapter">
                      <span className="project-chapter-number font-serif">{chapter.number}</span>
                      <span className="min-w-0 flex-1">
                        <span className="project-chapter-title">{chapter.title}</span>
                        {chapterProgress[chapter.id] !== 'completed' && (
                          <span className="project-chapter-meta">
                            {chapterProgress[chapter.id] === 'in_progress' ? 'Continue reading' : 'Start reading'}
                          </span>
                        )}
                      </span>
                      {chapterProgress[chapter.id] === 'completed' && <span className="reader-chapter-done">Read</span>}
                      <ChevronRight className="reader-chapter-chevron" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="reader-no-chapters">Wala pang nailathalang kabanata.</p>
            )}
          </section>
        )}

        {data.work.type === 'comic' ? (
          comicPages.length ? (
            <section aria-label="Comic pages" className={`reader-comic ${readerBackground}`}>
              <div className={`mx-auto flex max-w-3xl flex-col ${pageSpacing} ${data.comicReadingDirection === 'vertical' ? '' : 'p-3 sm:p-6'}`}>
                {(data.comicReadingDirection === 'vertical' ? comicPages : [comicPages[comicIndex] ?? comicPages[0]]).map((page) => (
                  <figure key={page.id} className="m-0">
                    <img src={page.imageUrl} alt={page.altText || `Comic page ${page.number}`} className="mx-auto block h-auto max-w-full" loading={page.number > 2 ? 'lazy' : 'eager'} />
                    {page.transcript && (
                      <figcaption className="mx-auto max-w-2xl p-4">
                        <details>
                          <summary className="min-h-11 cursor-pointer py-3 text-sm font-bold">Read page {page.number} transcript</summary>
                          <p className="whitespace-pre-wrap text-sm leading-6">{page.transcript}</p>
                        </details>
                      </figcaption>
                    )}
                  </figure>
                ))}
              </div>
              {data.comicReadingDirection !== 'vertical' && (
                <nav aria-label="Comic page navigation" className="flex items-center justify-between border-t border-current/15 p-3">
                  <button type="button" disabled={comicIndex <= 0} onClick={() => setComicIndex((index) => Math.max(0, index - 1))} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-current/20 px-4 text-sm font-bold disabled:opacity-40">
                    <ChevronLeft className="size-4" aria-hidden="true" /> Previous
                  </button>
                  <span className="text-xs">Page {comicIndex + 1} of {comicPages.length}</span>
                  <button type="button" disabled={comicIndex >= comicPages.length - 1} onClick={() => setComicIndex((index) => Math.min(comicPages.length - 1, index + 1))} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-4 text-sm font-bold text-accent-foreground disabled:opacity-40">
                    Next <ChevronRight className="size-4" aria-hidden="true" />
                  </button>
                </nav>
              )}
              {data.comicAuthorNote && <aside className="border-t border-current/15 p-5"><h2 className="font-bold">Author&apos;s note</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-6">{data.comicAuthorNote}</p></aside>}
            </section>
          ) : (
            <div className="reader-card reader-empty">
              <span className="reader-empty-icon"><SunOrMoon /></span>
              <h2 className="font-serif">Wala pang nailathalang comic pages</h2>
              <p>Subukan ulit mamaya habang inaayos ng artist ang episode.</p>
            </div>
          )
        ) : data.currentChapter && storyTab === 'read' ? (
          <div className="reader-card reader-chapter">
            <article id="reader-panel-read" className="reader-article">
              <div className="reader-chapter-top">
                <button type="button" onClick={() => setStoryTab('contents')} className="reader-back">
                  <ChevronLeft aria-hidden="true" />
                  Back to chapters
                </button>
                <span>Chapter {chapterIndex + 1} of {data.chapters.length}</span>
              </div>
              {data.currentChapter.headerImageUrl && (
                <div className="reader-chapter-header-image">
                  <Image src={data.currentChapter.headerImageUrl} alt="" fill sizes="(max-width: 768px) 100vw, 720px" className="object-cover" unoptimized />
                </div>
              )}
              <p className="reader-chapter-number">
                Chapter {data.currentChapter.number}
              </p>
              <h2 className="reader-chapter-title font-serif">{data.currentChapter.title}</h2>
              <div className="reader-woven-bar" aria-hidden="true" />
              {paragraphCommentCountError && (
                <p role="status" className="mt-3 text-center text-xs text-muted-foreground">{paragraphCommentCountError}</p>
              )}
              {chapterParagraphs.length ? (
                <div className="reader-text font-serif">
                  {chapterParagraphs.map((paragraph, index) => (
                    <section
                      key={`${data.currentChapter!.id}-${index}`}
                      id={`paragraph-discussion-${index}`}
                      className="group relative"
                      onPointerDown={(event) => beginParagraphPress(event, index, paragraph)}
                      onPointerUp={clearDiscussionPress}
                      onPointerCancel={clearDiscussionPress}
                      onPointerLeave={clearDiscussionPress}
                      onContextMenu={(event) => {
                        if (discussionPointerType.current !== 'touch') return
                        event.preventDefault()
                        clearDiscussionPress()
                        setSelectedDiscussion({ index, text: paragraph })
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => openDiscussion(index, paragraph)}
                        aria-expanded={selectedDiscussion?.index === index}
                        aria-label={`${selectedDiscussion?.index === index ? 'Close' : 'Open'} discussion for paragraph ${index + 1}${(paragraphCommentCountsChapterId === data.currentChapter!.id ? paragraphCommentCounts[index] ?? 0 : 0) > 0 ? `, ${paragraphCommentCounts[index]} ${paragraphCommentCounts[index] === 1 ? 'comment' : 'comments'}` : ''}`}
                        title="Discuss this paragraph"
                        className="absolute right-0 top-0 z-10 inline-flex min-h-8 min-w-8 -translate-y-2 items-center justify-center gap-1 rounded-full border border-border bg-card/95 px-2 font-sans text-muted-foreground opacity-0 shadow-sm transition-opacity hover:border-accent hover:text-accent focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent group-hover:opacity-100 group-focus-within:opacity-100 max-lg:opacity-60"
                      >
                        <MessageCircle className="size-3.5" aria-hidden="true" />
                        {(paragraphCommentCountsChapterId === data.currentChapter!.id ? paragraphCommentCounts[index] ?? 0 : 0) > 0 && (
                          <span className="text-[10px] font-bold">[{paragraphCommentCounts[index]}]</span>
                        )}
                      </button>
                      <p className="whitespace-pre-wrap">{paragraph}</p>
                    </section>
                  ))}
                </div>
              ) : (
                <p className="mt-8 text-center text-sm text-muted-foreground">Wala pang laman ang kabanatang ito.</p>
              )}
              {selectedDiscussion && (
                <div className="fixed inset-0 z-40 flex items-center justify-center p-4 lg:justify-end lg:p-6">
                  <button
                    type="button"
                    onClick={() => setSelectedDiscussion(null)}
                    className="absolute inset-0 bg-[var(--sl-modal-scrim)]"
                    aria-label="Close paragraph discussion"
                  />
                  <div className="relative z-10 w-full max-w-md font-sans text-base lg:mr-2 lg:w-[min(26rem,calc(100vw-3rem))]">
                    <ChapterDiscussionPanel
                      chapterId={data.currentChapter.id}
                      paragraphIndex={selectedDiscussion.index}
                      anchorText={selectedDiscussion.text}
                      storyAuthorId={data.work.authorId}
                      currentUserId={data.currentUserId}
                      onCommentCreated={(paragraphIndex) => {
                        if (paragraphIndex === null) return
                        setParagraphCommentCountsChapterId(data.currentChapter!.id)
                        setParagraphCommentCounts((counts) => ({
                          ...counts,
                          [paragraphIndex]: (counts[paragraphIndex] ?? 0) + 1,
                        }))
                      }}
                      onClose={() => setSelectedDiscussion(null)}
                      onLoginRequired={() => router.push(`/login?next=${encodeURIComponent(`/works/${data.work!.id}?chapter=${data.currentChapter!.number}`)}`)}
                    />
                  </div>
                </div>
              )}
              <div
                aria-hidden="true"
                ref={(element) => {
                  const chapter = data.currentChapter
                  if (!element || !data.currentUserId || !chapter?.body.trim() || chapterProgress[chapter.id] !== 'in_progress') return
                  const chapterId = chapter.id
                  const observer = new IntersectionObserver((entries) => {
                    if (!entries.some((entry) => entry.isIntersecting) || completionInFlight.current.has(chapterId)) return
                    completionInFlight.current.add(chapterId)
                    void (async () => {
                      try {
                        const { data: recorded, error } = await getSupabaseClient().rpc('record_my_chapter_reading_progress', {
                          p_chapter_id: chapterId,
                          p_completed: true,
                        })
                        if (error) {
                          setProgressError('Could not save chapter completion. Check your connection and try again.')
                          return
                        }
                        const status = recorded?.[0]?.status
                        if (status === 'completed') setChapterProgress((current) => ({ ...current, [chapterId]: 'completed' }))
                      } catch {
                        setProgressError('Could not save chapter completion. Check your connection and try again.')
                      } finally {
                        completionInFlight.current.delete(chapterId)
                      }
                    })()
                  }, { threshold: 1 })
                  observer.observe(element)
                  return () => observer.disconnect()
                }}
                className="h-px"
              />
              <p className="reader-ornament" aria-hidden="true">◆ ◆ ◆</p>
            </article>
            <nav aria-label="Chapter navigation" className="reader-chapter-nav">
              {previousChapter ? (
                <Link href={`/works/${data.work.id}?chapter=${previousChapter.number}`} className="studio-btn studio-btn-outline">
                  <ChevronLeft aria-hidden="true" />
                  Previous
                </Link>
              ) : (
                <button type="button" disabled className="studio-btn studio-btn-outline">
                  <ChevronLeft aria-hidden="true" />
                  Previous
                </button>
              )}
              <ChapterListButton workId={workId} chapters={data.chapters} currentChapterId={data.currentChapter.id} />
              {nextChapter ? (
                <Link href={`/works/${data.work.id}?chapter=${nextChapter.number}`} className="studio-btn studio-btn-outline reader-next">
                  Next
                  <ChevronRight aria-hidden="true" />
                </Link>
              ) : (
                <button type="button" disabled className="studio-btn studio-btn-outline reader-next">
                  Next
                  <ChevronRight aria-hidden="true" />
                </button>
              )}
            </nav>
          </div>
        ) : data.chapters.length === 0 ? (
          <div className="reader-card reader-empty">
            <span className="reader-empty-icon"><SunOrMoon /></span>
            <h2 className="font-serif">Wala pang nailathalang kabanata</h2>
            <p>Subukan ulit mamaya habang inaayos ng author ang kuwento.</p>
          </div>
        ) : null}
      </div>

      {data.work.type === 'story' && data.currentChapter && storyTab === 'read' && (
        <>
          <div id="chapter-discussion">
            <ChapterDiscussionPanel
              chapterId={data.currentChapter.id}
              paragraphIndex={null}
              anchorText=""
              storyAuthorId={data.work.authorId}
              currentUserId={data.currentUserId}
              heading={(
                <>
                  <p className="discussion-eyebrow"><SunOrMoon />This chapter</p>
                  <h3 className="discussion-title font-serif">Discussion</h3>
                </>
              )}
              onLoginRequired={() => router.push(`/login?next=${encodeURIComponent(`/works/${data.work!.id}?chapter=${data.currentChapter!.number}`)}`)}
              onSignUpRequired={() => router.push(`/signup?next=${encodeURIComponent(`/works/${data.work!.id}?chapter=${data.currentChapter!.number}`)}`)}
            />
          </div>
          {canContinueReading && (
            <button
              type="button"
              onClick={() => {
                const chapter = measureChapter()
                if (!chapter) return
                const furthest = furthestRead.current[data.currentChapter!.id] ?? 0
                const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
                window.scrollTo({
                  top: chapter.top + chapter.length * furthest,
                  behavior: reduceMotion ? 'instant' : 'smooth',
                })
              }}
              className="reader-continue"
            >
              <BookOpen aria-hidden="true" />
              Continue Reading
            </button>
          )}
        </>
      )}

      {data.work.type === 'story' && storyTab !== 'read' && (
        <section id="story-discussion" aria-labelledby="story-discussion-heading">
          <ChapterDiscussionPanel
            workId={data.work.id}
            storyAuthorId={data.work.authorId}
            paragraphIndex={null}
            anchorText=""
            currentUserId={data.currentUserId}
            heading={(
              <>
                <p className="discussion-eyebrow"><SunOrMoon />The whole story</p>
                <h2 id="story-discussion-heading" className="discussion-title font-serif">Story discussion</h2>
                <p className="discussion-subtitle">Talk about the story as a whole with other readers.</p>
              </>
            )}
            onLoginRequired={() => router.push(`/login?next=${encodeURIComponent(`/works/${data.work!.id}`)}`)}
            onSignUpRequired={() => router.push(`/signup?next=${encodeURIComponent(`/works/${data.work!.id}`)}`)}
          />
        </section>
      )}
    </div>
  )
}
