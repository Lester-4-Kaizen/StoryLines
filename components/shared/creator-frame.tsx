import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { PenLine } from 'lucide-react'
import { InabelPattern } from '@/components/shared/inabel-pattern'
import { SunOrMoon } from '@/components/shared/sun-or-moon'
import { Button } from '@/components/ui/button'
import type { Route } from '@/lib/types'

const STUDIO_LINKS: { href: Route; label: string }[] = [
  { href: '/create', label: 'Dashboard' },
  { href: '/create/works', label: 'My works' },
  { href: '/create/portfolio', label: 'Portfolio' },
  { href: '/create/works/analytics', label: 'Analytics' },
]

export function CreatorFrame({
  title,
  eyebrow,
  children,
  go,
}: {
  title: string
  eyebrow: string
  children: React.ReactNode
  go: (route: Route) => void
}) {
  const pathname = usePathname()

  // No tab is selected on setup and editor pages, because their address matches none of the links.
  return (
    <div className="sl-page flex w-full flex-col gap-6">
      <section className="sl-hero studio-hero">
        <InabelPattern id="studio-hero-inabel" className="sl-hero-pattern" />
        <div className="studio-hero-top">
          <header>
            <span className="home-eyebrow">
              <SunOrMoon />
              {eyebrow}
            </span>
            <h1 className="font-serif">{title}</h1>
          </header>
          <Button onClick={() => go('/create/works/new')} className="sl-btn sl-btn-primary studio-new-work">
            <PenLine data-icon="inline-start" /> New work
          </Button>
        </div>
        <nav aria-label="Creator studio" className="sl-tabs studio-tabs">
          {STUDIO_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={pathname === item.href ? 'page' : undefined}
              className="sl-tab"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </section>
      {children}
    </div>
  )
}
