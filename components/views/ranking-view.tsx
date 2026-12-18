'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { ArrowRight, BookOpen, Eye, Feather, LoaderCircle, Palette, UsersRound } from 'lucide-react'
import { InabelPattern } from '@/components/shared/inabel-pattern'
import { SunOrMoon } from '@/components/shared/sun-or-moon'
import { SunRays } from '@/components/shared/sun-rays'
import { useAppState } from '@/lib/app-state'
import { loadWorkRankings, type RankingCategory, type RankingPeriod, type WorkRankingEntry } from '@/lib/work-engagement'

type Category = 'Stories' | 'Comics' | 'Creators'

const CATEGORIES: { label: Category; value: RankingCategory; icon: typeof BookOpen }[] = [
  { label: 'Stories', value: 'stories', icon: BookOpen },
  { label: 'Comics', value: 'comics', icon: Palette },
  { label: 'Creators', value: 'creators', icon: Feather },
]

const PERIODS: RankingPeriod[] = [
  'Today',
  'This week',
  'This month',
  'All time',
]

function rankingHref(category: Category, entry: WorkRankingEntry) {
  return category === 'Creators'
    ? `/profile/${encodeURIComponent(entry.creator_id)}`
    : `/works/${encodeURIComponent(entry.entity_id)}`
}

function rankingMetric(category: Category, entry: WorkRankingEntry) {
  return category === 'Creators'
    ? { count: entry.follower_count, label: 'followers', Icon: UsersRound }
    : { count: entry.view_count, label: 'views', Icon: Eye }
}

function RankingArtwork({
  entry,
  category,
  featured = false,
}: {
  entry: WorkRankingEntry
  category: Category
  featured?: boolean
}) {
  const Icon = category === 'Stories' ? BookOpen : category === 'Comics' ? Palette : Feather
  const isCreator = category === 'Creators'

  return (
    <span
      className={`ranking-art ${featured ? 'ranking-art-featured' : ''} ${isCreator ? 'ranking-art-creator' : ''}`}
    >
      {isCreator && entry.creator_avatar_url ? (
        <Image
          src={entry.creator_avatar_url}
          alt=""
          fill
          sizes={featured ? '96px' : '46px'}
          className="object-cover"
          unoptimized
        />
      ) : !isCreator && entry.cover_image_url ? (
        <Image
          src={entry.cover_image_url}
          alt=""
          fill
          sizes={featured ? '96px' : '46px'}
          className="object-cover"
          unoptimized
        />
      ) : (
        <Icon className={featured ? 'size-7' : 'size-5'} aria-hidden="true" />
      )}
    </span>
  )
}

function RankingCard({
  entry,
  category,
  rank,
}: {
  entry: WorkRankingEntry
  category: Category
  rank: number
}) {
  const title = category === 'Creators' ? entry.creator_name : entry.title ?? 'Untitled work'
  const subtitle = category === 'Creators'
    ? `@${entry.creator_username || 'creator'}`
    : `by ${entry.creator_name} · ${entry.work_type === 'comic' ? 'Comic' : 'Story'}`
  const metric = rankingMetric(category, entry)
  const MetricIcon = metric.Icon

  return (
    <Link
      href={rankingHref(category, entry)}
      className={`ranking-podium ranking-podium-${rank}`}
    >
      {rank === 1 && <SunRays className="ranking-sun" />}
      <div className="ranking-podium-main">
        <RankingArtwork entry={entry} category={category} featured />
        <span className="min-w-0 flex-1">
          <span className="ranking-numeral">
            {rank}
            {rank === 1 && <span className="ranking-top" aria-hidden="true">TOP</span>}
          </span>
          <span className="ranking-podium-title">{title}</span>
          <span className="ranking-byline">
            {subtitle}
          </span>
          <span className="ranking-stats">
            {entry.view_count.toLocaleString()} views · {entry.like_count.toLocaleString()} likes
          </span>
        </span>
      </div>
      <span className="ranking-stat">
        <span className="ranking-stat-number">
          <MetricIcon className="size-4" aria-hidden="true" />
          {metric.count.toLocaleString()}
        </span>
        <span className="ranking-stat-label">{metric.label}</span>
      </span>
    </Link>
  )
}

export function RankingView() {
  const [category, setCategory] = useState<Category>('Stories')
  const [period, setPeriod] = useState<RankingPeriod>('This week')
  const [entries, setEntries] = useState<WorkRankingEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadVersion, setReloadVersion] = useState(0)
  const { create } = useAppState()
  const selectedCategory = CATEGORIES.find((item) => item.label === category) ?? CATEGORIES[0]
  const CategoryIcon = selectedCategory.icon
  const remainingEntries = entries.slice(3)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    void loadWorkRankings(selectedCategory.value, period)
      .then((results) => {
        if (active) setEntries(results)
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load rankings.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [selectedCategory.value, period, reloadVersion])

  return (
    <div className="sl-page flex w-full flex-col gap-6">
      <section className="sl-hero ranking-hero">
        <InabelPattern id="ranking-hero-inabel" className="sl-hero-pattern" />
        <header>
          <span className="home-eyebrow">
            <SunOrMoon />
            Community favorites
          </span>
          <h1 className="font-serif">Ranking.</h1>
          <p>
            A gentle pulse of what readers are loving.
          </p>
        </header>
        <div className="ranking-periods" role="radiogroup" aria-label="Ranking period">
          {PERIODS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setPeriod(item)}
              role="radio"
              aria-checked={period === item}
              className="ranking-period"
            >
              {item}
            </button>
          ))}
        </div>
      </section>

      <nav className="sl-tabs" aria-label="Ranking type">
        {CATEGORIES.map((item) => {
          const selected = item.label === category
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => setCategory(item.label)}
              aria-pressed={selected}
              className="sl-tab"
            >
              {item.label}
            </button>
          )
        })}
      </nav>

      {loading ? (
        <p role="status" className="ranking-note flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Loading rankings…
        </p>
      ) : error ? (
        <div className="ranking-note flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <p role="alert" className="text-sm text-destructive">{error}</p>
          <button type="button" onClick={() => setReloadVersion((version) => version + 1)} className="min-h-11 rounded-full border border-border px-4 text-sm font-bold hover:border-accent">
            Try again
          </button>
        </div>
      ) : entries.length ? (
        <>
          <section aria-label={`Top ${category.toLowerCase()}`}>
            <div className="ranking-podium-grid">
              {entries.slice(0, 3).map((entry, index) => (
                <RankingCard key={entry.entity_id} entry={entry} category={category} rank={index + 1} />
              ))}
            </div>
          </section>
          {remainingEntries.length > 0 && (
            <section aria-label={`More ranked ${category.toLowerCase()}`}>
              <ol start={4} className="ranking-list">
                {remainingEntries.map((entry, index) => {
                  const rank = index + 4
                  const title = category === 'Creators' ? entry.creator_name : entry.title ?? 'Untitled work'
                  const subtitle = category === 'Creators'
                    ? `@${entry.creator_username || 'creator'}`
                    : `by ${entry.creator_name} · ${entry.work_type === 'comic' ? 'Comic' : 'Story'}`
                  const metric = rankingMetric(category, entry)
                  const MetricIcon = metric.Icon

                  return (
                    <li key={entry.entity_id}>
                      <Link
                        href={rankingHref(category, entry)}
                        className="ranking-row"
                      >
                        <span className="ranking-row-rank">{rank}</span>
                        <RankingArtwork entry={entry} category={category} />
                        <span className="min-w-0 flex-1">
                          <span className="ranking-row-title">{title}</span>
                          <span className="ranking-byline">{subtitle}</span>
                          <span className="ranking-stats">
                            {entry.view_count.toLocaleString()} views · {entry.like_count.toLocaleString()} likes
                          </span>
                        </span>
                        <span className="ranking-row-stat">
                          <span className="ranking-row-number">
                            <MetricIcon className="size-4" aria-hidden="true" />
                            {metric.count.toLocaleString()}
                          </span>
                          <span>{metric.label}</span>
                        </span>
                        <ArrowRight className="ranking-row-arrow" aria-hidden="true" />
                      </Link>
                    </li>
                  )
                })}
              </ol>
            </section>
          )}
          <p className="ranking-footnote">
            Stories and comics rank by reads. Creators rank by followers; likes break ties.
          </p>
        </>
      ) : (
        <div className="ranking-note flex items-center gap-4 p-5 sm:px-6">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary text-accent">
            <CategoryIcon className="size-5" aria-hidden="true" />
          </span>
          <p className="flex-1 text-sm leading-6 text-muted-foreground">
            No published {category.toLowerCase()} are ranked for this period yet. Creators, stories, and comics appear here as they get views and likes.
          </p>
        </div>
      )}

      <section className="ranking-cta">
        <InabelPattern id="ranking-cta-inabel" className="ranking-cta-pattern" />
        <div className="ranking-cta-main">
          <span className="ranking-cta-icon">
            <SunOrMoon className="size-6" />
          </span>
          <div>
            <h2 className="font-serif">Be on the first board.</h2>
            <p>Publish a work and reader likes and views will place it here.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={create}
          className="ranking-cta-button"
        >
          {category === 'Creators' ? 'Share your work' : 'Publish your work'}
          <ArrowRight className="size-4" aria-hidden="true" />
        </button>
      </section>
    </div>
  )
}
