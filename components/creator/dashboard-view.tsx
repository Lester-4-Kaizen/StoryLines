'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  ArrowRight,
  BookOpen,
  Check,
  Eye,
  Heart,
  ImageIcon,
  PenLine,
  RefreshCw,
  UsersRound,
} from 'lucide-react'
import { CreatorFrame } from '@/components/shared/creator-frame'
import { EmptyState } from '@/components/shared/empty-state'
import { InabelPattern } from '@/components/shared/inabel-pattern'
import { Panel } from '@/components/shared/panel'
import { WorkCover } from '@/components/creator/work-cover'
import { useAppState } from '@/lib/app-state'
import { getSupabaseClient } from '@/lib/supabase'
import { loadMyWorkAnalytics } from '@/lib/work-engagement'
import { useWorks } from '@/lib/works-store'
import type { Route } from '@/lib/types'

type StudioProfile = {
  bio: string
  avatar_path: string | null
  open_for_collaboration: boolean
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String(Reflect.get(error, 'message'))
  }
  return 'Could not load your creator overview.'
}

export function DashboardView({ go }: { go: (route: Route) => void }) {
  const { works, hydrated, loadError, refreshWorks } = useWorks()
  const { currentUserId, badges } = useAppState()
  const [readsThisWeek, setReadsThisWeek] = useState<number | null>(null)
  const [followerCount, setFollowerCount] = useState<number | null>(null)
  const [profile, setProfile] = useState<StudioProfile | null>(null)
  const [statsLoading, setStatsLoading] = useState(true)
  const [statsError, setStatsError] = useState<string | null>(null)
  const published = works.filter((work) => work.status !== 'Draft')
  const drafts = works.filter((work) => work.status === 'Draft')
  const recent = works.slice(0, 3)

  useEffect(() => {
    if (!currentUserId) {
      setStatsLoading(false)
      return
    }
    let active = true
    setStatsLoading(true)
    setStatsError(null)
    void Promise.all([
      loadMyWorkAnalytics('This week'),
      getSupabaseClient()
        .from('profiles')
        .select('bio, avatar_path, open_for_collaboration')
        .eq('id', currentUserId)
        .single(),
      getSupabaseClient().rpc('get_browse_creator_stats', {
        p_profile_ids: [currentUserId],
      }),
    ]).then(([analytics, profileResult, followerResult]) => {
      if (profileResult.error) throw profileResult.error
      if (followerResult.error) throw followerResult.error
      if (!active) return
      setReadsThisWeek(analytics.reduce((sum, work) => sum + work.view_count, 0))
      setProfile(profileResult.data)
      setFollowerCount(Number(followerResult.data?.[0]?.follower_count ?? 0))
    }).catch((error: unknown) => {
      if (!active) return
      setStatsError(getErrorMessage(error))
      console.error('Could not load creator dashboard statistics', error)
    }).finally(() => {
      if (active) setStatsLoading(false)
    })
    return () => {
      active = false
    }
  }, [currentUserId])

  const metrics = [
    { label: 'Published', value: hydrated ? published.length : null, description: 'Stories and comics', Icon: BookOpen },
    { label: 'Drafts', value: hydrated ? drafts.length : null, description: 'Not yet published', Icon: PenLine },
    { label: 'Reads this week', value: readsThisWeek, description: 'Across your works', Icon: Eye },
    { label: 'Followers', value: followerCount, description: 'Your reader community', Icon: UsersRound },
  ]
  const profileSteps = [
    { label: 'Choose your creator badges', done: badges.some((badge) => badge === 'writer' || badge === 'artist') },
    { label: 'Add a bio and avatar', done: Boolean(profile?.bio.trim() && profile.avatar_path) },
    { label: 'Publish your first chapter', done: published.some((work) => (work.chapters?.length ?? 0) > 0) },
    { label: 'Open for collaboration', done: profile?.open_for_collaboration ?? false },
  ]

  const stepsDone = profileSteps.filter((step) => step.done).length

  return (
    <CreatorFrame eyebrow="Creator studio" title="Tahanan ng mga likha mo." go={go}>
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          <p>{loadError}</p>
          <button type="button" onClick={() => void refreshWorks()} className="inline-flex min-h-10 items-center gap-2 rounded-full px-3 font-bold hover:bg-destructive/10">
            <RefreshCw className="size-4" /> Try again
          </button>
        </div>
      )}

      <section className="studio-stats" aria-label="Creator overview">
        {metrics.map(({ label, value, description, Icon }) => (
          <Panel key={label} className="studio-card studio-stat">
            <span className="studio-label studio-stat-label">{label}</span>
            <p className="studio-stat-number">
              {value === null || (statsLoading && (label.startsWith('Reads') || label === 'Followers')) ? '—' : value.toLocaleString()}
            </p>
            <span className="studio-stat-icon">
              <Icon aria-hidden="true" />
            </span>
            <p className="studio-stat-text">{description}</p>
          </Panel>
        ))}
      </section>
      {statsError && (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          Hindi ma-load ang reads at followers: {statsError}
        </p>
      )}

      <div className="studio-columns">
        <Panel className="studio-card">
          <div className="flex flex-wrap items-end justify-between gap-x-3">
            <div>
              <h2 className="studio-card-title font-serif">Pick up where you left off</h2>
              <p className="studio-card-text">Recent work and drafts from your studio.</p>
            </div>
            <Link href="/create/works" className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-bold text-accent hover:underline">
              View all <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>

          {!hydrated ? (
            <div className="mt-3 flex flex-col gap-2" aria-label="Loading your works">
              {[0, 1, 2].map((item) => <div key={item} className="h-[4.5rem] animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />)}
            </div>
          ) : loadError ? (
            <p className="mt-4 text-sm text-muted-foreground">Recent works can’t be shown until the project list loads.</p>
          ) : recent.length === 0 ? (
            <div className="py-4">
              <EmptyState icon={<BookOpen />} title="Your studio is ready" message="Start with a story and it will appear here as you work." action="Write a story" onAction={() => go('/create/works/new')} />
            </div>
          ) : (
            <div className="mt-5 flex flex-col gap-3.5">
              {recent.map((work) => (
                <article key={work.id} className="studio-recent">
                  <WorkCover src={work.coverImageUrl} title={work.title} className="studio-recent-cover" />
                  <div className="studio-recent-main">
                    <Link href={`/create/works/${work.id}`} className="studio-work-title">{work.title}</Link>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="studio-pill studio-pill-type">{work.type}</span>
                      <span className={`studio-pill studio-pill-${work.status.toLowerCase()}`}>{work.status}</span>
                      <span className="studio-work-meta">{work.chapters?.length ?? 0} chapters</span>
                    </div>
                  </div>
                  <Link href={`/create/works/${work.id}`} className="studio-btn studio-btn-primary">
                    <PenLine aria-hidden="true" />
                    {work.type === 'story' ? 'Continue writing' : 'Manage'}
                  </Link>
                </article>
              ))}
              <Link href="/create/works" className="studio-btn studio-btn-dashed">
                See all your works
                <ArrowRight aria-hidden="true" />
              </Link>
            </div>
          )}
        </Panel>

        <aside className="flex min-w-0 flex-col gap-4">
          <Panel className="studio-card">
            <h2 className="studio-label">Start something new</h2>
            <div className="mt-3.5 flex flex-col gap-2.5">
              <button type="button" onClick={() => go('/create/works/new')} className="studio-start studio-start-ready">
                <span className="studio-start-icon">
                  <PenLine aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <strong>Write a story</strong>
                  Build it chapter by chapter
                </span>
                <ArrowRight aria-hidden="true" />
              </button>
              <div className="studio-start" aria-disabled="true">
                <span className="studio-start-icon">
                  <ImageIcon aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <strong>Publish a comic</strong>
                  Unavailable while comic image hosting is unsupported
                </span>
                <span className="studio-pill studio-pill-type" aria-hidden="true">Soon</span>
              </div>
              <div className="studio-start" aria-disabled="true">
                <span className="studio-start-icon">
                  <ImageIcon aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <strong>Share artwork</strong>
                  Standalone artwork publishing is coming later
                </span>
                <span className="studio-pill studio-pill-type" aria-hidden="true">Soon</span>
              </div>
            </div>
          </Panel>

          <Panel className="studio-card">
            <div className="flex items-center justify-between gap-3">
              <h2 className="studio-label">Make your profile shine</h2>
              <span className="studio-count">{stepsDone} / {profileSteps.length}</span>
            </div>
            <div className="studio-progress mt-2.5" aria-hidden="true">
              <div style={{ width: `${(stepsDone / profileSteps.length) * 100}%` }} />
            </div>
            <ul className="mt-4 flex flex-col gap-3">
              {profileSteps.map((step) => (
                <li key={step.label}>
                  <Link href="/settings/account" className={`studio-step ${step.done ? 'studio-step-done' : ''}`}>
                    <span className="studio-step-mark" role="img" aria-label={step.done ? 'Complete' : 'Incomplete'}>
                      {step.done && <Check aria-hidden="true" />}
                    </span>
                    <span>{step.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>

          <div className="studio-collab">
            <InabelPattern id="studio-collab-inabel" className="studio-collab-pattern" />
            <h2 className="font-serif">Need a cover artist or co-writer?</h2>
            <p>Meet creators and find your next creative partner.</p>
            <Link href="/collaborate" className="studio-btn studio-btn-cream">
              Find collaborators <Heart aria-hidden="true" />
            </Link>
          </div>
        </aside>
      </div>
    </CreatorFrame>
  )
}
