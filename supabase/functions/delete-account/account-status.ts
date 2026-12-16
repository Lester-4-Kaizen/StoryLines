export type AccountStatusRow = {
  account_status: string | null
  suspended_until: string | null
}

// Matches public.moderation_account_is_active(): an ended suspension counts as active,
// and anything unknown counts as restricted.
export function isAccountActive(profile: AccountStatusRow | null, now = Date.now()) {
  if (!profile) return false
  if (profile.account_status === 'active') return true
  if (profile.account_status !== 'suspended' || !profile.suspended_until) return false
  const suspendedUntil = Date.parse(profile.suspended_until)
  return Number.isFinite(suspendedUntil) && suspendedUntil <= now
}
