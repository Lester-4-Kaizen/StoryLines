import type { SupabaseClient, User } from '@supabase/supabase-js'

/**
 * Returns the logged-in user, or null for a visitor.
 *
 * Supabase reports "nobody is logged in" as an AuthSessionMissingError. Public
 * pages must treat that as a normal visit. Any other error is a real failure.
 */
export async function getOptionalUser(supabase: SupabaseClient): Promise<User | null> {
  const { data, error } = await supabase.auth.getUser()
  if (error && error.name !== 'AuthSessionMissingError') throw error
  return data.user ?? null
}
