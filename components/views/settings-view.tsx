'use client'

import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Ban, BookOpen, Check, ChevronDown, ImageIcon, PenLine, RotateCcw, Sun, Trash2 } from 'lucide-react'
import { InabelDiamond } from '@/components/shared/inabel-pattern'
import { Panel } from '@/components/shared/panel'
import { CrescentMoon, SunOrMoon } from '@/components/shared/sun-or-moon'
import { PwaInstallPanel } from '@/components/shared/pwa-install-panel'
import { WarningAppealsPanel } from '@/components/moderation/warning-appeals-panel'
import { getSupabaseClient } from '@/lib/supabase'
import type { Badge } from '@/lib/types'

export type SettingsSection = 'account' | 'privacy' | 'appearance' | 'account-data'

function clearLocalAccountData(userId: string) {
  const draftPrefix = `storylines-editor-draft:${userId}:`
  const draftKeys: string[] = []
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index)
    if (key?.startsWith(draftPrefix)) draftKeys.push(key)
  }
  for (const key of draftKeys) window.localStorage.removeItem(key)

  const legacyPosts = window.localStorage.getItem('storylines-community-posts')
  if (!legacyPosts) return
  const parsed: unknown = JSON.parse(legacyPosts)
  if (!Array.isArray(parsed)) throw new Error('The saved community post list is not valid JSON data.')
  const remaining = parsed.filter((post: unknown) => (
    typeof post !== 'object'
    || post === null
    || !('authorId' in post)
    || Reflect.get(post, 'authorId') !== userId
  ))
  window.localStorage.setItem('storylines-community-posts', JSON.stringify(remaining))
}

async function accountFunctionErrorMessage(error: { message: string; context?: unknown }) {
  let message = error.message
  if (error.context instanceof Response) {
    try {
      const payload: unknown = await error.context.clone().json()
      if (
        typeof payload === 'object'
        && payload !== null
        && 'error' in payload
        && typeof payload.error === 'string'
      ) {
        message = payload.error
      }
    } catch (parseError) {
      console.error('Could not read the account maintenance error response', parseError)
    }
  }

  if (/failed to send a request to the edge function/i.test(message)) {
    return 'Account maintenance is unavailable because the delete-account Supabase Edge Function is not deployed or reachable. Ask the site owner to deploy it, then retry.'
  }
  return message
}

export function SettingsView({
  section,
  badges,
  activeRole,
  changeRole,
  saveBadges,
  themeMode,
  setThemeMode,
  isLoggedIn,
  refreshSession,
}: {
  section: SettingsSection
  badges: Badge[]
  activeRole: Badge
  changeRole: (role: Badge) => Promise<void>
  saveBadges: (badges: Badge[]) => Promise<void>
  themeMode: 'light' | 'dark'
  setThemeMode: (mode: 'light' | 'dark') => void
  isLoggedIn: boolean
  refreshSession: () => Promise<void>
}) {
  const router = useRouter()
  const [blockedAccounts, setBlockedAccounts] = useState<Array<{ id: string; displayName: string; username: string }>>([])
  const [blockedLoading, setBlockedLoading] = useState(false)
  const [blockedError, setBlockedError] = useState<string | null>(null)
  const [unblockingAccountId, setUnblockingAccountId] = useState<string | null>(null)
  const [draftBadges, setDraftBadges] = useState(badges)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [roleSaving, setRoleSaving] = useState(false)
  const [roleError, setRoleError] = useState<string | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const [resetConfirmation, setResetConfirmation] = useState('')
  const [resetPending, setResetPending] = useState(false)
  const [resetError, setResetError] = useState<string | null>(null)
  const [resetNotice, setResetNotice] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteConfirmation, setDeleteConfirmation] = useState('')
  const [deletePending, setDeletePending] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  useEffect(() => {
    setDraftBadges(badges)
  }, [badges])

  useEffect(() => {
    if (!isLoggedIn || section !== 'privacy') {
      setBlockedAccounts([])
      setBlockedError(null)
      setBlockedLoading(false)
      return
    }
    let active = true
    setBlockedLoading(true)
    setBlockedError(null)
    void (async () => {
      const supabase = getSupabaseClient()
      const { data: { user }, error: userError } = await supabase.auth.getUser()
      if (userError) throw userError
      if (!user) {
        if (active) setBlockedAccounts([])
        return
      }
      const { data: blockedRows, error: blockedError } = await supabase.rpc('get_my_blocked_accounts')
      if (blockedError) throw blockedError
      if (active) {
        setBlockedAccounts((blockedRows ?? []).map((account: {
          account_id: string
          display_name: string
          username: string
        }) => ({
          id: account.account_id,
          displayName: account.display_name,
          username: account.username,
        })))
      }
    })().catch((error: unknown) => {
      if (active) setBlockedError(error instanceof Error ? error.message : 'Could not load blocked accounts.')
    }).finally(() => {
      if (active) setBlockedLoading(false)
    })
    return () => {
      active = false
    }
  }, [isLoggedIn, section])

  const unblockAccount = async (accountId: string) => {
    setUnblockingAccountId(accountId)
    setBlockedError(null)
    try {
      const { error } = await getSupabaseClient().rpc('set_community_message_account_control', {
        p_account_id: accountId,
        p_status: 'none',
      })
      if (error) throw error
      setBlockedAccounts((current) => current.filter((account) => account.id !== accountId))
    } catch (error) {
      setBlockedError(error instanceof Error ? error.message : 'Could not unblock this account.')
    } finally {
      setUnblockingAccountId(null)
    }
  }

  const toggleDraftBadge = (badge: Badge) => {
    setDraftBadges((current) => {
      const next = current.includes(badge)
        ? current.filter((item) => item !== badge)
        : [...current, badge]
      return next.length ? next : ['reader']
    })
    setSaved(false)
    setSaveError(null)
  }

  const saveChanges = async () => {
    setSaving(true)
    setSaveError(null)
    setSaved(false)
    try {
      await saveBadges(draftBadges)
      setSaved(true)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Hindi na-save ang iyong roles. Subukan ulit.')
    } finally {
      setSaving(false)
    }
  }

  const selectRole = async (role: Badge) => {
    setRoleSaving(true)
    setRoleError(null)
    try {
      await changeRole(role)
    } catch (error) {
      setRoleError(error instanceof Error ? error.message : 'Hindi napalitan ang active role. Subukan ulit.')
    } finally {
      setRoleSaving(false)
    }
  }

  const resetAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isLoggedIn || resetConfirmation !== 'RESET' || resetPending) return
    setResetPending(true)
    setResetError(null)
    setResetNotice(null)

    try {
      const supabase = getSupabaseClient()
      const { data: { user }, error: userError } = await supabase.auth.getUser()
      if (userError) throw userError
      if (!user) throw new Error('Mag-log in ulit bago i-reset ang account.')

      const { data, error } = await supabase.functions.invoke('delete-account', {
        body: { action: 'reset', confirmation: resetConfirmation },
      })
      if (error) throw new Error(await accountFunctionErrorMessage(error))

      let notice = ''
      try {
        clearLocalAccountData(user.id)
      } catch (cleanupError) {
        console.error('Account was reset, but this browser could not clear all local account drafts', cleanupError)
        notice = 'Na-reset ang account, pero hindi nalinis ang ilang lokal na draft sa browser na ito.'
      }
      if (
        typeof data === 'object'
        && data !== null
        && 'warning' in data
        && typeof data.warning === 'string'
      ) {
        notice = notice ? `${notice} ${data.warning}` : data.warning
      }

      setResetOpen(false)
      setResetConfirmation('')
      try {
        const { error: tokenError } = await supabase.auth.refreshSession()
        if (tokenError) throw tokenError
        await refreshSession()
      } catch (refreshError) {
        console.error('Account was reset, but the session role could not be refreshed', refreshError)
        notice = notice
          ? `${notice} Mag-log out at mag-log in ulit para ma-update ang Reader role.`
          : 'Na-reset ang account, pero hindi na-refresh ang Reader role. Mag-log out at mag-log in ulit.'
      }
      setResetNotice(notice || 'Na-reset na ang account mo bilang Reader. Nananatili ang login mo.')
      router.refresh()
    } catch (error) {
      setResetError(error instanceof Error
        ? error.message
        : 'Hindi natapos ang account reset. Subukan ulit.')
    } finally {
      setResetPending(false)
    }
  }

  const deleteAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isLoggedIn || deleteConfirmation !== 'DELETE' || deletePending) return
    setDeletePending(true)
    setDeleteError(null)

    try {
      const supabase = getSupabaseClient()
      const { data: { user }, error: userError } = await supabase.auth.getUser()
      if (userError) throw userError
      if (!user) throw new Error('Mag-log in ulit bago burahin ang account.')

      const { error } = await supabase.functions.invoke('delete-account', {
        body: { confirmation: deleteConfirmation },
      })
      if (error) throw new Error(await accountFunctionErrorMessage(error))

      let deviceCleanupFailed = false
      try {
        clearLocalAccountData(user.id)
      } catch (cleanupError) {
        console.error('Account was deleted, but this browser could not clear all local account drafts', cleanupError)
        deviceCleanupFailed = true
      }

      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
      if (signOutError) console.error('Account was deleted, but its local session could not be cleared', signOutError)
      router.replace(`/login?account=deleted${deviceCleanupFailed ? '&deviceCleanup=failed' : ''}`)
      router.refresh()
    } catch (error) {
      setDeleteError(error instanceof Error
        ? error.message
        : 'Hindi natapos ang account deletion. Walang pagbabago kung hindi nakumpirma ang pagtanggal. Subukan ulit.')
    } finally {
      setDeletePending(false)
    }
  }

  return (
      <div>
        {section === 'account' && (
        <section id="settings-account">
          <div>
            <p className="sun-eyebrow settings-eyebrow"><SunOrMoon />Account</p>
            <h2 className="settings-title">Roles and capabilities</h2>
          </div>
          <Panel className="settings-card">
            <InabelDiamond className="corner-diamond" />
            <span className="sun-eyebrow settings-eyebrow"><SunOrMoon />Ikaw ang masusunod dito</span>
            <h3 className="settings-card-title">Upgrade account</h3>
            <p className="settings-text">
              Puwede kang pumili ng higit sa isang role. Ikaw ang bahala kung paano sasali. Switch any badge on or off at any time.
            </p>
            {isLoggedIn && (
              <Link href="/settings/privacy#blocked-accounts" className="settings-blocked-link">
                <Ban className="size-4" aria-hidden="true" /> Manage blocked accounts
              </Link>
            )}
            <div className="role-rows">
              <div className="role-row">
                <span className="role-icon role-icon-reader"><BookOpen aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <h2>Reader</h2>
                  <p className="role-text">Read stories and comics, follow creators, and join the conversation.</p>
                  <p className="role-meta">Always on</p>
                </div>
                <span className="role-included"><Check aria-hidden="true" />Included</span>
              </div>
              <div className="role-row">
                <span className="role-icon role-icon-writer"><PenLine aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <h2>Writer badge</h2>
                  <p className="role-text">Maglathala ng kuwento at magbahagi sa community.</p>
                  <p className="role-meta">Unlocks: publishing stories · posting in Community · Story editor</p>
                </div>
                <label className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center">
                  <span className="sr-only">Writer badge</span>
                  <input type="checkbox" checked={draftBadges.includes('writer')} onChange={() => toggleDraftBadge('writer')} className="toggle" />
                </label>
              </div>
              <div className="role-row">
                <span className="role-icon role-icon-artist"><ImageIcon aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <h2>Artist / Comics badge</h2>
                  <p className="role-text">Mag-publish ng comics at ibahagi ang mga illustrated na likha mo.</p>
                  <p className="role-meta">Unlocks: publishing comics · art portfolio · posting in Community</p>
                </div>
                <label className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center">
                  <span className="sr-only">Artist badge</span>
                  <input type="checkbox" checked={draftBadges.includes('artist')} onChange={() => toggleDraftBadge('artist')} className="toggle" />
                </label>
              </div>
            </div>
            {badges.length > 1 && (
              <div className="active-role">
                <div className="min-w-0 flex-1 basis-60">
                  <label htmlFor="active-role">Active role</label>
                  <p>Piliin kung Reader, Writer, o Artist ang gagamitin sa Community.</p>
                </div>
                <span className="active-role-select">
                  <select
                    id="active-role"
                    value={activeRole}
                    disabled={roleSaving}
                    onChange={(event) => {
                      const selected = event.target.value
                      if (selected === 'reader' || selected === 'writer' || selected === 'artist') {
                        void selectRole(selected)
                      }
                    }}
                  >
                    {badges.map((badge) => (
                      <option key={badge} value={badge}>
                        {badge === 'artist' ? 'Artist / Comics' : badge.charAt(0).toUpperCase() + badge.slice(1)}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden="true" />
                </span>
                {roleError && <p role="alert" className="w-full text-sm text-destructive">{roleError}</p>}
              </div>
            )}
            <div className="settings-footer">
              <div aria-live="polite" className="text-sm text-muted-foreground">
                {saveError ? <span role="alert" className="text-destructive">{saveError}</span> : saved ? 'Changes saved.' : 'Your badges show on your profile.'}
              </div>
              <button
                type="button"
                onClick={() => void saveChanges()}
                disabled={saving || draftBadges.length === badges.length && draftBadges.every((badge) => badges.includes(badge))}
                className="pill-btn pill-btn-primary settings-save"
              >
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </Panel>
        </section>
        )}

        {section === 'privacy' && (
          <section id="settings-safety">
            <div>
              <p className="sun-eyebrow settings-eyebrow"><SunOrMoon />Privacy &amp; safety</p>
              <h2 className="settings-title">Your safety settings</h2>
            </div>
            {isLoggedIn ? (
            <div className="settings-cards">
              <div id="blocked-accounts" className="scroll-mt-24">
                <Panel className="settings-card">
            <InabelDiamond className="corner-diamond" />
                  <span className="sun-eyebrow settings-eyebrow"><SunOrMoon />Privacy and safety</span>
                  <h3 className="settings-card-title">Blocked accounts</h3>
                  <p className="settings-text">Blocked accounts are hidden from your profiles, feeds, works, and messages, and you are automatically unfollowed. Unblock here to see them again; following will not be restored automatically.</p>
                  {blockedLoading ? (
                    <p className="mt-4 text-sm text-muted-foreground" role="status">Loading blocked accounts…</p>
                  ) : blockedError ? (
                    <p className="mt-4 text-sm text-destructive" role="alert">{blockedError}</p>
                  ) : blockedAccounts.length ? (
                    <ul className="blocked-list">
                      {blockedAccounts.map((account) => (
                        <li key={account.id}>
                          <span className="settings-ban">
                            <Ban aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-bold">{account.displayName}</span>
                            <span className="block truncate text-[13px] text-muted-foreground">@{account.username}</span>
                          </span>
                          <button type="button" onClick={() => void unblockAccount(account.id)} disabled={unblockingAccountId !== null} className="pill-btn">
                            {unblockingAccountId === account.id ? 'Unblocking…' : 'Unblock'}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="blocked-empty">
                      <span className="settings-ban"><Ban aria-hidden="true" /></span>
                      You haven’t blocked any accounts.
                    </p>
                  )}
                </Panel>
              </div>

              <div id="warning-appeals" className="scroll-mt-24">
                <WarningAppealsPanel />
              </div>
            </div>
            ) : (
              <Panel className="settings-card">
                <InabelDiamond className="corner-diamond" />
                <h3 className="settings-card-title">Sign in to manage privacy and safety</h3>
                <p className="settings-text">Blocked accounts and warning appeals are available when you’re signed in.</p>
                <Link href="/login?next=%2Fsettings%2Fprivacy" className="pill-btn pill-btn-primary settings-action">
                  Sign in
                </Link>
              </Panel>
            )}
          </section>
        )}

        {section === 'appearance' && (
        <section id="settings-appearance">
          <div>
            <p className="sun-eyebrow settings-eyebrow"><SunOrMoon />Personalization</p>
            <h2 className="settings-title">Appearance &amp; device</h2>
          </div>
          <div className="settings-cards settings-cards-even">
          <Panel className="settings-card">
            <InabelDiamond className="corner-diamond" />
            <span className="sun-eyebrow settings-eyebrow"><SunOrMoon />Personalize your reading space</span>
            <h3 className="settings-card-title">Theme mode</h3>
            <p className="settings-text">Piliin ang komportableng itsura ng StoryLines sa device na ito.</p>
            <div className="theme-options" role="group" aria-label="Theme mode">
              <button
                type="button"
                aria-pressed={themeMode === 'light'}
                onClick={() => setThemeMode('light')}
                className="theme-option"
              >
                <span className="theme-preview theme-preview-light" aria-hidden="true">
                  <span className="theme-preview-title" />
                  <span className="theme-preview-line" />
                  <span className="theme-preview-button" />
                </span>
                <span className="theme-option-label">
                  <Sun aria-hidden="true" /> Light
                  <span className="theme-check" aria-hidden="true">
                    {themeMode === 'light' && <Check />}
                  </span>
                </span>
              </button>
              <button
                type="button"
                aria-pressed={themeMode === 'dark'}
                onClick={() => setThemeMode('dark')}
                className="theme-option"
              >
                <span className="theme-preview theme-preview-dark" aria-hidden="true">
                  <span className="theme-preview-title" />
                  <span className="theme-preview-line" />
                  <span className="theme-preview-button" />
                </span>
                <span className="theme-option-label">
                  <CrescentMoon /> Dark
                  <span className="theme-check" aria-hidden="true">
                    {themeMode === 'dark' && <Check />}
                  </span>
                </span>
              </button>
            </div>
          </Panel>

          <Panel className="settings-card">
            <InabelDiamond className="corner-diamond" />
            <span className="sun-eyebrow settings-eyebrow settings-eyebrow-sea"><SunOrMoon />StoryLines on your device</span>
            <PwaInstallPanel />
          </Panel>
          </div>
        </section>
        )}

        {section === 'account-data' && (
        <section id="settings-account-data">
          <div>
            <p className="sun-eyebrow settings-eyebrow"><SunOrMoon />Account management</p>
            <h2 className="settings-title">Manage your account data</h2>
          </div>
          <div className="settings-cards">
          <Panel className="settings-card">
            <InabelDiamond className="corner-diamond" />
            <span className="sun-eyebrow settings-eyebrow settings-eyebrow-sun"><SunOrMoon />Keep your login</span>
            <h3 className="settings-card-title">Reset account data</h3>
            <p className="settings-text">
              Buburahin ang stories, comics, chapters, posts, comments, likes, saves, follows, messages, reading history, profile photo, at iba pang account data mo. Babalik sa Reader ang account, pero mananatili ang email, username, display name, at login mo. Hindi ito password reset.
            </p>
            <p className="settings-text">
              Hindi mababawi ang data pagkatapos ng reset. Kung gusto mo lang palitan ang password, <Link href="/forgot-password" className="settings-link">mag-reset ng password</Link> sa halip.
            </p>
            {resetNotice && <p role="status" className="mt-3 text-sm text-muted-foreground">{resetNotice}</p>}
            {!isLoggedIn ? (
              <Link
                href="/login?next=%2Fsettings%2Faccount-data"
                className="pill-btn settings-action"
              >
                Mag-log in para magpatuloy
              </Link>
            ) : !resetOpen ? (
              <button
                type="button"
                onClick={() => {
                  setResetOpen(true)
                  setResetError(null)
                  setResetNotice(null)
                }}
                className="pill-btn settings-action"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
                Reset account data
              </button>
            ) : (
              <form className="mt-4 grid gap-3" onSubmit={(event) => void resetAccount(event)}>
                <label htmlFor="reset-account-confirmation" className="text-sm font-semibold">
                  Type <span className="font-mono">RESET</span> to confirm. Your login will remain active.
                </label>
                <input
                  id="reset-account-confirmation"
                  type="text"
                  autoComplete="off"
                  value={resetConfirmation}
                  onChange={(event) => setResetConfirmation(event.target.value)}
                  disabled={resetPending}
                  className="settings-input"
                  aria-describedby={resetError ? 'reset-account-error' : undefined}
                  required
                />
                {resetError && <p id="reset-account-error" role="alert" className="text-sm text-destructive">{resetError}</p>}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={resetPending}
                    onClick={() => {
                      setResetOpen(false)
                      setResetConfirmation('')
                      setResetError(null)
                    }}
                    className="pill-btn"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={resetPending || resetConfirmation !== 'RESET'}
                    className="pill-btn pill-btn-primary"
                  >
                    {resetPending ? 'Resetting account…' : 'Reset all account data'}
                  </button>
                </div>
              </form>
            )}
          </Panel>

          <Panel className="settings-card settings-card-danger">
            <InabelDiamond className="corner-diamond" />
            <span className="sun-eyebrow settings-eyebrow settings-eyebrow-danger"><SunOrMoon />Irreversible action</span>
            <h3 className="settings-card-title">Delete account</h3>
            <p className="settings-text">
              Permanenteng mabubura ang profile, posts, comments, stories, comics, likes, saves, follows, messages, at uploaded images mo. Hindi na ito maibabalik.
            </p>
            <p className="settings-text">
              Kung password lang ang gusto mong palitan, <Link href="/forgot-password" className="settings-link">mag-reset ng password</Link> sa halip.
            </p>
            {!isLoggedIn ? (
              <Link
                href="/login?next=%2Fsettings%2Faccount-data"
                className="pill-btn settings-action"
              >
                Mag-log in para magpatuloy
              </Link>
            ) : !deleteOpen ? (
              <button
                type="button"
                onClick={() => {
                  setDeleteOpen(true)
                  setDeleteError(null)
                }}
                className="pill-btn settings-action settings-delete"
              >
                <Trash2 className="size-4" aria-hidden="true" />
                Permanently delete account
              </button>
            ) : (
              <form className="mt-4 grid gap-3" onSubmit={(event) => void deleteAccount(event)}>
                <label htmlFor="delete-account-confirmation" className="text-sm font-semibold">
                  Type <span className="font-mono">DELETE</span> to confirm
                </label>
                <input
                  id="delete-account-confirmation"
                  type="text"
                  autoComplete="off"
                  value={deleteConfirmation}
                  onChange={(event) => setDeleteConfirmation(event.target.value)}
                  disabled={deletePending}
                  className="settings-input"
                  aria-describedby={deleteError ? 'delete-account-error' : undefined}
                  required
                />
                {deleteError && <p id="delete-account-error" role="alert" className="text-sm text-destructive">{deleteError}</p>}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={deletePending}
                    onClick={() => {
                      setDeleteOpen(false)
                      setDeleteConfirmation('')
                      setDeleteError(null)
                    }}
                    className="pill-btn"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={deletePending || deleteConfirmation !== 'DELETE'}
                    className="pill-btn pill-btn-danger"
                  >
                    {deletePending ? 'Deleting account…' : 'Delete everything'}
                  </button>
                </div>
              </form>
            )}
          </Panel>
          </div>
        </section>
        )}
      </div>
  )
}
