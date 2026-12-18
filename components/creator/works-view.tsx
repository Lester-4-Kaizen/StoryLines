'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { BookOpen, ChevronDown, Eye, Grid2X2, Heart, List, PenLine, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CreatorFrame } from '@/components/shared/creator-frame'
import { EmptyState } from '@/components/shared/empty-state'
import { Panel } from '@/components/shared/panel'
import { WorkCover } from '@/components/creator/work-cover'
import { loadMyWorkAnalytics, type WorkAnalyticsEntry } from '@/lib/work-engagement'
import { useWorks } from '@/lib/works-store'
import type { Route, Work } from '@/lib/types'

type WorkFilter = 'All' | 'Draft' | 'Published' | 'Complete'
type WorkLayout = 'list' | 'grid'

function workTypeLabel(type: Work['type']) {
  return type === 'story' ? 'Story' : type === 'comic' ? 'Comic' : 'Artwork'
}

function filteredByStatus(work: Work, filter: WorkFilter) {
  if (filter === 'Draft') return work.status === 'Draft'
  if (filter === 'Published') return work.status !== 'Draft'
  if (filter === 'Complete') return work.status === 'Complete'
  return true
}

export function WorksView({ go }: { go: (route: Route) => void }) {
  const { works, hydrated, loadError, refreshWorks } = useWorks()
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<WorkFilter>('All')
  const [typeFilter, setTypeFilter] = useState<'All' | Work['type']>('All')
  const [sort, setSort] = useState<'edited' | 'title' | 'created'>('edited')
  const [layout, setLayout] = useState<WorkLayout>('list')
  const [analytics, setAnalytics] = useState<WorkAnalyticsEntry[]>([])
  const [analyticsError, setAnalyticsError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void loadMyWorkAnalytics('All time')
      .then((results) => {
        if (active) setAnalytics(results)
      })
      .catch((error: unknown) => {
        if (!active) return
        const message = error instanceof Error ? error.message : 'Could not load work statistics.'
        setAnalyticsError(message)
        console.error('Could not load work statistics in My works', error)
      })
    return () => {
      active = false
    }
  }, [])

  const analyticsById = useMemo(() => new Map(analytics.map((item) => [item.work_id, item])), [analytics])
  const statusCounts: Record<WorkFilter, number> = {
    All: works.length,
    Draft: works.filter((work) => work.status === 'Draft').length,
    Published: works.filter((work) => work.status !== 'Draft').length,
    Complete: works.filter((work) => work.status === 'Complete').length,
  }
  const visibleWorks = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    const filtered = works.filter((work) =>
      filteredByStatus(work, statusFilter)
      && (typeFilter === 'All' || work.type === typeFilter)
      && (!normalizedQuery || `${work.title} ${work.synopsis ?? ''} ${work.genre ?? ''}`.toLowerCase().includes(normalizedQuery)),
    )
    if (sort === 'title') return filtered.slice().sort((first, second) => first.title.localeCompare(second.title))
    if (sort === 'created') return filtered.slice().sort((first, second) => second.createdAt - first.createdAt)
    return filtered
  }, [query, sort, statusFilter, typeFilter, works])

  return (
    <CreatorFrame eyebrow="Creator studio / mga gawa" title="Mga gawa mo." go={go}>
      <nav aria-label="Filter works by status" className="sl-chips studio-chips">
        {(['All', 'Draft', 'Published', 'Complete'] as const).map((filter) => (
          <button
            key={filter}
            type="button"
            aria-pressed={statusFilter === filter}
            onClick={() => setStatusFilter(filter)}
            className="sl-chip"
          >
            {filter === 'All' ? 'All works' : filter === 'Draft' ? 'Drafts' : filter === 'Complete' ? 'Complete' : 'Published'}
            <span className="sr-only">{' · '}</span>
            <span className="studio-chip-count">{hydrated ? statusCounts[filter].toLocaleString() : '—'}</span>
          </button>
        ))}
      </nav>

      <div className="studio-toolbar">
        <label className="studio-search">
          <Search aria-hidden="true" />
          <span className="sr-only">Search your works</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title, genre, or blurb…" />
        </label>
        <label className="sl-select">
          Format
          <select aria-label="Filter by format" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as typeof typeFilter)}>
            <option value="All">All</option><option value="story">Story</option><option value="comic">Comic</option><option value="art">Artwork</option>
          </select>
          <ChevronDown aria-hidden="true" />
        </label>
        <label className="sl-select">
          Sort
          <select aria-label="Sort works" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
            <option value="edited">Recently edited</option><option value="created">Recently created</option><option value="title">Title A–Z</option>
          </select>
          <ChevronDown aria-hidden="true" />
        </label>
        <div className="studio-layout" role="group" aria-label="Work layout">
          <button type="button" aria-label="List view" aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>
            <List aria-hidden="true" />
          </button>
          <button type="button" aria-label="Grid view" aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}>
            <Grid2X2 aria-hidden="true" />
          </button>
        </div>
      </div>

      {loadError && works.length > 0 && (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">{loadError}</p>
      )}
      {analyticsError && (
        <p role="status" className="rounded-xl border border-border bg-secondary/50 p-3 text-xs text-muted-foreground">
          Views and likes are temporarily unavailable. {analyticsError}
        </p>
      )}

      {!hydrated ? (
        <div className="flex flex-col gap-3" aria-label="Loading your works">{[0, 1, 2].map((item) => <div key={item} className="h-24 animate-pulse rounded-2xl bg-card motion-reduce:animate-none" />)}</div>
      ) : loadError && works.length === 0 ? (
        <Panel className="flex flex-col items-start gap-3">
          <h2 className="font-serif text-xl font-bold">Hindi ma-load ang works mo</h2>
          <p role="alert" className="text-sm text-muted-foreground">{loadError}</p>
          <Button type="button" variant="outline" onClick={() => void refreshWorks()} className="min-h-11 rounded-full">Try again</Button>
        </Panel>
      ) : works.length === 0 ? (
        <EmptyState icon={<BookOpen />} title="Your studio is ready" message="Create your first Story project and manage drafts or published works here." action="Create a work" onAction={() => go('/create/works/new')} />
      ) : visibleWorks.length === 0 ? (
        <EmptyState icon={<Search />} title="No matching works" message="Change the search or filters to find your other projects." />
      ) : layout === 'list' ? (
        <div className="flex flex-col gap-4">
          {visibleWorks.map((work) => {
            const stats = analyticsById.get(work.id)
            return (
              <article key={work.id} className="studio-work">
                <WorkCover src={work.coverImageUrl} title={work.title} className="studio-work-cover" />
                <div className="studio-work-main">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="studio-pill studio-pill-type">{workTypeLabel(work.type)}</span>
                    {work.genre && <span className="studio-pill">{work.genre}</span>}
                    <span className={`studio-pill studio-pill-${work.status.toLowerCase()}`}>{work.status}</span>
                  </div>
                  <Link href={`/create/works/${work.id}`} className="studio-work-title">{work.title}</Link>
                  <p className="studio-work-meta mt-1">{work.chapters?.length ?? 0} {work.type === 'comic' ? 'pages / episodes' : 'chapters'} · created {new Date(work.createdAt).toLocaleDateString()}</p>
                </div>
                <div className="studio-work-stats">
                  <div>
                    <span className="studio-work-stat-label">Views</span>
                    <span className="studio-work-stat-number">{stats?.view_count.toLocaleString() ?? '—'}</span>
                  </div>
                  <div>
                    <span className="studio-work-stat-label">Likes</span>
                    <span className="studio-work-stat-number">{stats?.like_count.toLocaleString() ?? '—'}</span>
                  </div>
                </div>
                <div className="studio-work-actions">
                  <Link href={`/create/works/${work.id}`} className="studio-btn studio-btn-primary">
                    <PenLine aria-hidden="true" />
                    Edit
                  </Link>
                  {work.status !== 'Draft' && (
                    <Link href={`/works/${work.id}`} className="studio-btn studio-btn-outline">
                      <Eye aria-hidden="true" />
                      View
                    </Link>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleWorks.map((work) => {
            const stats = analyticsById.get(work.id)
            return (
              <Panel key={work.id} className="studio-card flex flex-col">
                <WorkCover src={work.coverImageUrl} title={work.title} className="h-44 w-full" />
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <span className="studio-pill studio-pill-type">{workTypeLabel(work.type)}</span>
                  <span className={`studio-pill studio-pill-${work.status.toLowerCase()}`}>{work.status}</span>
                </div>
                <h2 className="studio-work-title mt-2">{work.title}</h2>
                <div className="studio-work-meta mt-2 flex items-center gap-4">
                  <span className="inline-flex items-center gap-1"><Eye className="size-3.5" />{stats?.view_count.toLocaleString() ?? '—'}</span>
                  <span className="inline-flex items-center gap-1"><Heart className="size-3.5" />{stats?.like_count.toLocaleString() ?? '—'}</span>
                </div>
                <Link href={`/create/works/${work.id}`} className="studio-btn studio-btn-primary mt-3">
                  <PenLine aria-hidden="true" /> Edit work
                </Link>
                {work.status !== 'Draft' && <Link href={`/works/${work.id}`} className="mt-1 inline-flex min-h-11 items-center justify-center text-sm font-bold text-accent hover:underline">View published work</Link>}
              </Panel>
            )
          })}
        </div>
      )}
    </CreatorFrame>
  )
}
