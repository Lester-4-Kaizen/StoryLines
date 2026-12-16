import { describe, expect, it } from 'vitest'
import { isAccountActive } from '../../supabase/functions/delete-account/account-status'

const now = Date.parse('2026-12-16T00:00:00Z')

describe('account status before a reset', () => {
  it('allows active accounts and ended suspensions', () => {
    expect(isAccountActive({ account_status: 'active', suspended_until: null }, now)).toBe(true)
    expect(isAccountActive({ account_status: 'suspended', suspended_until: '2026-12-15T00:00:00Z' }, now)).toBe(true)
  })

  it('refuses banned and suspended accounts', () => {
    expect(isAccountActive({ account_status: 'banned', suspended_until: null }, now)).toBe(false)
    expect(isAccountActive({ account_status: 'suspended', suspended_until: '2026-12-20T00:00:00Z' }, now)).toBe(false)
    expect(isAccountActive({ account_status: 'suspended', suspended_until: null }, now)).toBe(false)
  })

  it('refuses when the status is missing or unknown', () => {
    expect(isAccountActive(null, now)).toBe(false)
    expect(isAccountActive({ account_status: null, suspended_until: null }, now)).toBe(false)
  })
})
