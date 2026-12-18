'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { AppWindow, Database, ShieldCheck, UserRound } from 'lucide-react'
import { Panel } from '@/components/shared/panel'
import { SunOrMoon } from '@/components/shared/sun-or-moon'
import { useAppState } from '@/lib/app-state'

const navigation = [
  { label: 'Account & roles', href: '/settings/account', icon: UserRound },
  { label: 'Privacy & safety', href: '/settings/privacy', icon: ShieldCheck, requiresLogin: true },
  { label: 'Appearance & device', href: '/settings/appearance', icon: AppWindow },
  { label: 'Account data', href: '/settings/account-data', icon: Database },
]

export function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { isLoggedIn } = useAppState()

  return (
    <div className="sl-page settings-page">
      <aside className="settings-aside">
        <Panel className="settings-card settings-sidebar">
          <div className="banig-strip" aria-hidden="true" />
          <p className="sun-eyebrow settings-eyebrow"><SunOrMoon />Preferences</p>
          <h1>Settings</h1>
          <nav aria-label="Settings navigation" className="settings-nav">
            {navigation
              .filter((item) => !item.requiresLogin || isLoggedIn)
              .map(({ label, href, icon: Icon }) => {
                const active = pathname === href
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className="settings-nav-link"
                  >
                    <span className="settings-nav-icon"><Icon className="size-4" aria-hidden="true" /></span>
                    <span className="min-w-0">{label}</span>
                  </Link>
                )
              })}
          </nav>
        </Panel>
      </aside>
      <main className="min-w-0">{children}</main>
    </div>
  )
}
