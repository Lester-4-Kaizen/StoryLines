'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { ArrowRight, BookOpen, Compass, Eye, Heart, LoaderCircle, PenLine, Search, Smartphone, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/shared/empty-state'
import { InabelPattern } from '@/components/shared/inabel-pattern'
import { SunOrMoon } from '@/components/shared/sun-or-moon'
import { SunRays } from '@/components/shared/sun-rays'
import { SectionHeading } from '@/components/shared/section-heading'
import { PwaInstallPanel } from '@/components/shared/pwa-install-panel'
import { loadWorkRankings, type WorkRankingEntry } from '@/lib/work-engagement'
import type { Route } from '@/lib/types'

// Decorative page background. It sits behind everything and fills the whole page.
function HomeBackdrop() {
  return (
    <svg className="home-backdrop" aria-hidden="true">
      <defs>
        <pattern id="home-capiz" width="56" height="56" patternUnits="userSpaceOnUse" fill="none">
          <rect className="home-backdrop-capiz-line" x="3" y="3" width="50" height="50" rx="4" strokeWidth="1.4" />
          <circle className="home-backdrop-capiz-shell" cx="28" cy="28" r="15" fillOpacity="0.6" />
          <circle className="home-backdrop-capiz-ring" cx="28" cy="28" r="7" />
        </pattern>
      </defs>

      {/* Left strip, beside the hero */}
      <rect className="home-backdrop-capiz" y="120" width="10%" height="760" fill="url(#home-capiz)" />

      {/* Right strip, measured up from the page bottom so it stays below the ranking link */}
      <svg x="90%" y="100%" width="10%" overflow="visible">
        <rect className="home-backdrop-capiz" y="-650" width="100%" height="530" fill="url(#home-capiz)" />
      </svg>

      {/* Rings, top right under the header */}
      <svg x="100%" overflow="visible">
        <g className="home-backdrop-rings" transform="translate(-60 160)" fill="none" strokeWidth="1.5">
          <circle r="90" />
          <circle r="64" />
          <circle r="38" />
        </g>
      </svg>

      {/* Sun (moon in dark mode), bottom left, sized to fit the gap between the collab card and the footer */}
      <svg y="100%" overflow="visible">
        <g className="home-backdrop-sun" transform="translate(60 -160)">
          <g className="light-only">
            <path
              d="M0-38V-20M0 20V38M-38 0H-20M20 0H38M-27-27-14-14M14 14 27 27M27-27 14-14M-14 14-27 27"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle r="13" fill="currentColor" />
          </g>
          <path className="dark-only" d="M-21.6 10.2A24 24 0 1 0 10.2-21.6A22.8 22.8 0 0 1-21.6 10.2Z" fill="currentColor" />
        </g>
      </svg>
    </svg>
  )
}

// Decorative diamonds between the feature cards and Trending.
function SectionDivider() {
  return (
    <div className="home-divider" aria-hidden="true">
      <svg className="home-divider-band">
        <defs>
          <pattern id="home-inabel-band" width="48" height="48" patternUnits="userSpaceOnUse">
            <path
              d="M24 4 44 24 24 44 4 24Z M24 14 34 24 24 34 14 24Z M24 21 27 24 24 27 21 24Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#home-inabel-band)" />
      </svg>
      <span className="home-divider-line" />
      <svg width="132" height="20" viewBox="0 0 132 20" fill="none" strokeWidth="1.6">
        <path d="M10 2 18 10 10 18 2 10Z" stroke="var(--sl-terracotta)" />
        <path d="M38 2 46 10 38 18 30 10Z" stroke="var(--sl-sun)" />
        <path d="M66 1 75 10 66 19 57 10Z M66 6 70 10 66 14 62 10Z" stroke="var(--sl-link-strong)" />
        <path d="M94 2 102 10 94 18 86 10Z" stroke="var(--sl-sun)" />
        <path d="M122 2 130 10 122 18 114 10Z" stroke="var(--sl-sea)" />
      </svg>
      <span className="home-divider-line" />
    </div>
  )
}

function TrendingSection({ go }: { go: (route: Route) => void }) {
  const [entries, setEntries] = useState<WorkRankingEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void loadWorkRankings('works', 'This week')
      .then((results) => {
        if (active) setEntries(results.slice(0, 4))
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load trending works.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <section className="flex flex-col gap-5">
      <div className="home-trending-head flex flex-wrap items-end justify-between gap-3">
        <SectionHeading
          icon={<Sparkles />}
          title="Trending ngayong linggo"
          description="Nakaayos ayon sa views at likes ngayong linggo."
        />
        <button type="button" onClick={() => go('/ranking')} className="home-trending-link min-h-11 hover:underline">
          Tingnan ang ranking <ArrowRight className="ml-1 inline size-4" aria-hidden="true" />
        </button>
      </div>
      {loading ? (
        <p role="status" className="flex items-center gap-2 rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Kinukuha ang trending works…
        </p>
      ) : error ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">{error}</p>
      ) : entries.length ? (
        <ol className="home-trending-grid">
          {entries.map((entry, index) => (
            <li key={entry.entity_id}>
              <Link href={`/works/${encodeURIComponent(entry.entity_id)}`} className="home-story-card group flex h-full min-h-36 gap-4 transition hover:-translate-y-0.5">
                <span className="home-story-cover relative h-32 w-[5.25rem] shrink-0 overflow-hidden bg-secondary text-accent">
                  {entry.cover_image_url ? (
                    <Image
                      src={entry.cover_image_url}
                      alt=""
                      fill
                      sizes="84px"
                      className="object-cover transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none"
                      unoptimized
                    />
                  ) : (
                    <span className="flex size-full items-center justify-center" aria-hidden="true">
                      <BookOpen className="size-7" />
                    </span>
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="home-story-rank">#{index + 1} · {entry.work_type === 'comic' ? 'Comic' : 'Story'}</span>
                  <span className="home-story-title mt-2 line-clamp-2">{entry.title}</span>
                  <span className="mt-1 truncate text-xs text-muted-foreground">by {entry.creator_name}</span>
                  <span className="home-story-stats mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-3">
                    <span className="inline-flex items-center gap-1"><Eye className="size-3.5" aria-hidden="true" />{entry.view_count.toLocaleString()}</span>
                    <span className="inline-flex items-center gap-1"><Heart className="size-3.5" aria-hidden="true" />{entry.like_count.toLocaleString()}</span>
                    <span className="ml-auto font-bold text-foreground">{entry.view_count.toLocaleString()} views</span>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState
          icon={<Compass />}
          title="May puwang pa sa estante"
          message="Wala pang nailalathalang public works. Ikaw kaya ang maglagay ng unang kuwentong babalikan dito?"
          action="Tuklasin ang browse"
          onAction={() => go('/browse')}
        />
      )}
    </section>
  )
}

export function HomeView({
  creator,
  onCreate,
  go,
}: {
  creator: boolean
  onCreate: () => void
  go: (route: Route) => void
}) {
  const [search, setSearch] = useState('')
  const [installBannerOpen, setInstallBannerOpen] = useState(true)
  const router = useRouter()

  useEffect(() => {
    try {
      const dismissedUntil = Number(window.localStorage.getItem('storylines-install-banner-dismissed') || 0)
      setInstallBannerOpen(Date.now() >= dismissedUntil)
    } catch {
      setInstallBannerOpen(true)
    }
  }, [])

  const dismissInstallBanner = () => {
    setInstallBannerOpen(false)
    try {
      window.localStorage.setItem('storylines-install-banner-dismissed', String(Date.now() + 7 * 24 * 60 * 60 * 1000))
    } catch {
      // The banner can still be dismissed for this page session.
    }
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const query = search.trim()
    if (query) router.push(`/browse?search=${encodeURIComponent(query)}`)
    else go('/browse')
  }

  return (
    <div className="sl-home flex flex-col">
      <HomeBackdrop />
      <section className="home-hero relative overflow-hidden px-5 py-8 sm:px-10 sm:py-11 lg:px-14 lg:py-16">
        <InabelPattern id="home-hero-inabel" className="home-hero-pattern" />
        <SunRays className="home-hero-sun" />
        <div className="relative z-10 grid min-w-0 items-center gap-9 lg:grid-cols-[1.05fr_.95fr] lg:gap-8">
          <div className="min-w-0 max-w-2xl">
            <span className="home-eyebrow">
              <SunOrMoon />
              Para sa mga Pilipinong manlilikha
            </span>
            <h1 className="mt-5">
              Mga kuwentong
              <br />
              atin.
            </h1>
            <p className="home-hero-copy mt-5">
              Mula sa kuwentong-bayan at kababalaghan hanggang sa kuwentong-barbero at mga karanasan sa araw-araw—dito nagtatagpo ang mga kuwentong naririnig, nararanasan, at nililikha ng mga Pilipino.
            </p>
            <div className="home-hero-actions mt-6 flex flex-col gap-3 min-[420px]:flex-row">
              <Button onClick={onCreate} className="sl-btn sl-btn-primary min-w-0 whitespace-normal">
                <PenLine data-icon="inline-start" />
                {creator ? 'Gumawa ng bagong obra' : 'Simulan ang gawa mo'}
              </Button>
              <Button variant="outline" onClick={() => go('/browse')} className="sl-btn sl-btn-secondary min-w-0 whitespace-normal">
                Mag-browse ng mga kuwento
                <ArrowRight data-icon="inline-end" />
              </Button>
            </div>

            <form onSubmit={submitSearch} role="search" className="home-search mt-6 flex min-w-0 w-full max-w-xl items-center gap-2">
              <Search className="size-4 shrink-0" aria-hidden="true" />
              <label className="sr-only" htmlFor="home-search">Maghanap ng kuwento, komiks, o creator</label>
              <input
                id="home-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Hanap kuwento, komiks, o creator..."
                className="min-w-0 flex-1 bg-transparent text-base outline-none"
              />
              <Button type="submit" className="sl-btn sl-btn-primary home-search-button">
                Hanapin
              </Button>
            </form>
          </div>

          <div className="home-book-art mx-auto hidden w-full max-w-md items-end justify-center gap-3 pb-2 sm:flex lg:justify-end" aria-hidden="true">
            <div className="home-book home-book-one"><span>Isang munting simula</span></div>
            <div className="home-book home-book-two"><Sparkles className="mb-3 size-5" /><span>Mga kuwentong<br />ikaw ang bida</span></div>
            <div className="home-book home-book-three"><span>Likha mo.<br />Mundo mo.</span></div>
          </div>
        </div>
      </section>

      {installBannerOpen && (
        <section className="home-install" aria-label="Install StoryLines">
          <div className="home-install-icon hidden sm:flex" aria-hidden="true">
            <Smartphone className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <PwaInstallPanel compact />
          </div>
          <button
            type="button"
            onClick={dismissInstallBanner}
            className="home-install-close"
            aria-label="Dismiss install banner"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </section>
      )}

      <section className="grid gap-5 sm:grid-cols-2" aria-label="Mga puwedeng gawin sa StoryLines">
        <button type="button" onClick={() => go('/browse')} className="home-path-card group text-left">
          <span className="section-icon"><BookOpen className="size-6" /></span>
          <h2>Magbasa</h2>
          <p>Tumuklas ng mga kuwento at komiks mula sa kapwa Pinoy.</p>
        </button>
        <button type="button" onClick={() => go('/collaborate')} className="home-path-card home-path-card-collab group text-left">
          <span className="section-icon"><Sparkles className="size-6" /></span>
          <h2>Makipagtulungan</h2>
          <p>Humanap ng ka-writing o ka-collab na kapareho ng pangarap.</p>
        </button>
      </section>

      <SectionDivider />

      <TrendingSection go={go} />

      <section className="home-community-panel px-6 py-10 sm:px-10 sm:py-14 lg:px-16">
        <InabelPattern id="home-collab-inabel" className="home-community-pattern" />
        <span className="eyebrow home-dark-eyebrow relative"><SunOrMoon />Sama-samang lumikha</span>
        <div className="relative mt-3 flex flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-3xl font-bold tracking-tight sm:text-[46px] sm:leading-[1.1]">Mas masaya kapag may kaagapay.</h2>
            <p className="mt-3 max-w-[640px] text-[17px] leading-[1.65]">
              Writer ka man o alagad ng sining, may lugar ka rito. Baka dito mo mahanap ang susunod mong ka-collab.
            </p>
          </div>
          <Button variant="outline" onClick={() => go('/collaborate')} className="sl-btn sl-btn-cream w-full sm:w-auto">
            Hanap ka-collab
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      </section>

    </div>
  )
}
