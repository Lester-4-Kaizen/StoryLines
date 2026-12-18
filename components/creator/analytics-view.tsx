'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { BookOpen, Eye, FileText, Heart, LoaderCircle, Sparkles } from 'lucide-react'
import { CreatorFrame } from '@/components/shared/creator-frame'
import { EmptyState } from '@/components/shared/empty-state'
import { Panel } from '@/components/shared/panel'
import { WorkCover } from '@/components/creator/work-cover'
import { useWorks } from '@/lib/works-store'
import { loadMyWorkAnalytics, type RankingPeriod, type WorkAnalyticsEntry } from '@/lib/work-engagement'
import type { Route } from '@/lib/types'

const PERIODS: RankingPeriod[] = ['Today', 'This week', 'This month', 'All time']

export function AnalyticsView({ go }: { go: (route: Route) => void }) {
  const { works, hydrated, loadError, refreshWorks } = useWorks()
  const [period, setPeriod] = useState<RankingPeriod>('This month')
  const [analytics, setAnalytics] = useState<WorkAnalyticsEntry[]>([])
  const [analyticsLoading, setAnalyticsLoading] = useState(true)
  const [analyticsError, setAnalyticsError] = useState<string | null>(null)
  const [reloadVersion, setReloadVersion] = useState(0)
  const published = works.filter((work) => work.status !== 'Draft')
  const drafts = works.filter((work) => work.status === 'Draft')
  const totalViews = analytics.reduce((total, work) => total + work.view_count, 0)
  const totalLikes = analytics.reduce((total, work) => total + work.like_count, 0)
  const maxViews = useMemo(
    () => analytics.reduce((maximum, work) => Math.max(maximum, work.view_count), 0),
    [analytics],
  )
  const chartWidth = Math.max(600, analytics.length * 100 + 56)

  useEffect(() => {
    let active = true
    setAnalyticsLoading(true)
    setAnalyticsError(null)
    void loadMyWorkAnalytics(period)
      .then((results) => {
        if (active) setAnalytics(results)
      })
      .catch((error: unknown) => {
        if (!active) return
        const message = error instanceof Error ? error.message : 'Could not load work analytics.'
        setAnalyticsError(message)
        console.error('Could not load creator work analytics', error)
      })
      .finally(() => {
        if (active) setAnalyticsLoading(false)
      })
    return () => {
      active = false
    }
  }, [period, reloadVersion])

  const metrics = [
    { label: 'Published works', value: published.length, icon: <BookOpen aria-hidden="true" />, ready: hydrated },
    { label: 'Drafts', value: drafts.length, icon: <FileText aria-hidden="true" />, ready: hydrated },
    { label: `Reads · ${period}`, value: totalViews, icon: <Eye aria-hidden="true" />, ready: !analyticsLoading && !analyticsError },
  ]

  return (
    <CreatorFrame eyebrow="Creator studio / analytics" title="Your stories, in motion." go={go}>
      <div className="studio-period-row">
        <p className="text-base text-muted-foreground">
          A clear look at your published work and the readers finding it.
        </p>
        <div className="ranking-periods" role="radiogroup" aria-label="Analytics period">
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
      </div>

      {loadError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          <p role="alert">{loadError}</p>
          <button type="button" onClick={() => void refreshWorks()} className="min-h-10 rounded-full px-3 font-bold hover:bg-destructive/10">Retry works</button>
        </div>
      )}

      <section aria-label="Creator analytics overview" className="studio-stats">
        {metrics.map((metric) => (
          <Panel key={metric.label} className="studio-card studio-stat">
            <span className="studio-label studio-stat-label">{metric.label}</span>
            <p className="studio-stat-number">
              {metric.ready ? metric.value.toLocaleString() : '—'}
            </p>
            <span className="studio-stat-icon">{metric.icon}</span>
          </Panel>
        ))}
      </section>

      <Panel className="studio-card">
        <div className="studio-performance-head">
          <div>
            <h2 className="studio-card-title font-serif">Work performance</h2>
            <p className="studio-card-text">
              Reads per published story or comic · {period.toLowerCase()}
            </p>
          </div>
          {!analyticsLoading && !analyticsError && analytics.length > 0 && (
            <div className="studio-totals">
              <span>Total reads: <strong>{totalViews.toLocaleString()}</strong></span>
              <span>Total likes: <strong>{totalLikes.toLocaleString()}</strong></span>
            </div>
          )}
        </div>

        {analyticsLoading ? (
          <p role="status" className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Loading performance…
          </p>
        ) : analyticsError ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-destructive/40 bg-destructive/5 p-4">
            <p role="alert" className="text-sm text-destructive">Could not load reading analytics: {analyticsError}</p>
            <button type="button" onClick={() => setReloadVersion((version) => version + 1)} className="min-h-10 rounded-full px-4 text-sm font-bold text-accent hover:bg-secondary">Try again</button>
          </div>
        ) : analytics.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              icon={<Sparkles />}
              title="No published stories or comics yet"
              message="Publish a story or comic to see its reads and likes here."
              action="Create a work"
              onAction={() => go('/create/works/new')}
            />
          </div>
        ) : (
          <>
            <div className="studio-chart mt-5">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold">Reads by work</h3>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">Compare published stories and comics · {period.toLowerCase()}</p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-2 text-[13px] text-muted-foreground">
                  <span className="studio-chart-swatch" aria-hidden="true" />
                  Reads
                </span>
              </div>
              <svg
                role="img"
                aria-label={`Bar chart of reads by published work for ${period.toLowerCase()}`}
                viewBox={`0 0 ${chartWidth} 260`}
                className="block h-[260px] min-w-[600px]"
                style={{ width: `${chartWidth}px` }}
              >
                {(() => {
                  const plotLeft = 48
                  const plotRight = chartWidth - 16
                  const plotTop = 16
                  const plotBottom = 202
                  const plotHeight = plotBottom - plotTop
                  const chartMax = maxViews || 1
                  const interval = (plotRight - plotLeft) / analytics.length
                  const barWidth = Math.min(48, interval * 0.58)
                  const ticks = [chartMax, Math.round(chartMax / 2), 0]

                  return (
                    <>
                      {ticks.map((tick, index) => {
                        const y = plotTop + (plotHeight * index) / (ticks.length - 1)
                        return (
                          <g key={`${tick}-${index}`}>
                            <line x1={plotLeft} y1={y} x2={plotRight} y2={y} className="studio-chart-grid" strokeDasharray={index === ticks.length - 1 ? undefined : '4 5'} />
                            <text x={plotLeft - 9} y={y + 4} textAnchor="end" className="studio-chart-axis">
                              {tick.toLocaleString()}
                            </text>
                          </g>
                        )
                      })}
                      {analytics.map((work, index) => {
                        const center = plotLeft + interval * (index + 0.5)
                        const barHeight = (work.view_count / chartMax) * plotHeight
                        const barLeft = center - barWidth / 2
                        const barTop = plotBottom - barHeight
                        const radius = Math.min(6, barHeight)
                        const label = work.title.length > 12 ? `${work.title.slice(0, 11)}…` : work.title
                        return (
                          <g key={work.work_id}>
                            <path
                              d={[
                                `M${barLeft} ${plotBottom}V${barTop + radius}`,
                                `q0 ${-radius} ${radius} ${-radius}`,
                                `h${barWidth - radius * 2}`,
                                `q${radius} 0 ${radius} ${radius}`,
                                `V${plotBottom}Z`,
                              ].join('')}
                              className="studio-chart-bar"
                            >
                              <title>{`${work.title}: ${work.view_count.toLocaleString()} reads`}</title>
                            </path>
                            <text x={center} y={plotBottom + 20} textAnchor="middle" className="studio-chart-name">
                              {label}
                            </text>
                            <text x={center} y={plotBottom + 37} textAnchor="middle" className="studio-chart-axis">
                              {work.view_count.toLocaleString()} reads
                            </text>
                          </g>
                        )
                      })}
                    </>
                  )
                })()}
              </svg>
              <ul className="sr-only">
                {analytics.map((work) => (
                  <li key={work.work_id}>{work.title}: {work.view_count.toLocaleString()} reads, {work.like_count.toLocaleString()} likes.</li>
                ))}
              </ul>
            </div>

            <div className="mt-4 space-y-3">
              {analytics.map((work) => {
                const barWidth = maxViews > 0 ? (work.view_count / maxViews) * 100 : 0
                const creatorWork = works.find((item) => item.id === work.work_id)
                return (
                  <article key={work.work_id} className="studio-performance">
                    <div className="studio-performance-work">
                      <WorkCover src={creatorWork?.coverImageUrl} title={work.title} className="studio-performance-cover" />
                      <div className="min-w-0">
                        <Link href={`/works/${encodeURIComponent(work.work_id)}`} className="block truncate font-bold hover:text-accent hover:underline">{work.title}</Link>
                        <span className="studio-pill studio-pill-type mt-1 inline-block">{work.work_type === 'story' ? 'Story' : 'Comic'}</span>
                      </div>
                    </div>
                    <div
                      className="studio-progress"
                      role="img"
                      aria-label={`${work.view_count.toLocaleString()} reads, ${maxViews > 0 ? Math.round(barWidth) : 0}% of the most-read work`}
                    >
                      <div className="transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${barWidth}%` }} />
                    </div>
                    <div className="studio-performance-stats">
                      <span><Eye aria-hidden="true" /><strong>{work.view_count.toLocaleString()}</strong></span>
                      <span><Heart aria-hidden="true" /><strong>{work.like_count.toLocaleString()}</strong></span>
                    </div>
                  </article>
                )
              })}
            </div>
          </>
        )}
      </Panel>
    </CreatorFrame>
  )
}
