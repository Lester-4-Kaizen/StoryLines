import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from './fake-supabase'

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: createClient }))
vi.mock('@/lib/supabase/config', () => ({ isSupabaseConfigured: true }))

import { getOptionalUser } from '@/lib/auth/optional-user'
import { getProfilePageData } from '@/lib/profile-data'
import { getReaderPageData } from '@/lib/reader-data'

const WORK_ID = '11111111-1111-4111-8111-111111111111'
const AUTHOR_ID = '22222222-2222-4222-8222-222222222222'
const READER_ID = '33333333-3333-4333-8333-333333333333'

const author = {
  id: AUTHOR_ID,
  display_name: 'Maya Santos',
  username: 'maya',
  roles: ['writer'],
  created_at: '2026-10-22T00:00:00Z',
}
const tables = {
  creator_works: [{ id: WORK_ID, author_id: AUTHOR_ID, title: 'Ang Parola', type: 'story', synopsis: '', genre: 'Drama', language: 'Filipino', status: 'Ongoing', cover_image_url: null }],
  creator_work_chapters: [{ id: 'chapter-1', chapter_number: 1, title: 'Simula', body: 'Noong unang panahon.' }],
  profiles: [author],
}
const rpcs = {
  get_creator_work_engagement: [{ view_count: 12, like_count: 3, liked_by_me: false }],
  get_community_follow_counts: [{ followers: 5, following: 2 }],
}
const PRIVATE_TABLES = ['library_saved_works', 'library_reading_progress', 'community_post_likes', 'community_saved_posts', 'community_follows']

function useSupabase(options: Parameters<typeof fakeSupabase>[0]) {
  const fake = fakeSupabase(options)
  createClient.mockResolvedValue(fake.client)
  return fake
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('getOptionalUser', () => {
  it('returns null for a visitor', async () => {
    await expect(getOptionalUser(fakeSupabase({}).client)).resolves.toBeNull()
  })

  it('returns the logged-in user', async () => {
    await expect(getOptionalUser(fakeSupabase({ userId: READER_ID }).client)).resolves.toMatchObject({ id: READER_ID })
  })

  it('still reports real login failures', async () => {
    const authError = new Error('Supabase is down')
    await expect(getOptionalUser(fakeSupabase({ authError }).client)).rejects.toBe(authError)
  })
})

describe('reading a work', () => {
  it('works for a logged-out visitor, without private data', async () => {
    const { requestedTables } = useSupabase({ tables, rpcs })
    const data = await getReaderPageData(WORK_ID, 1)

    expect(data.error).toBeNull()
    expect(data.work).toMatchObject({ title: 'Ang Parola', authorName: 'Maya Santos' })
    expect(data.currentChapter?.body).toBe('Noong unang panahon.')
    expect(data).toMatchObject({ currentUserId: null, isSaved: false, likedByMe: false, viewCount: 12, likeCount: 3 })
    expect(requestedTables.filter((table) => PRIVATE_TABLES.includes(table))).toEqual([])
  })

  it('still works for a logged-in reader', async () => {
    useSupabase({ userId: READER_ID, tables: { ...tables, library_saved_works: [{ work_id: WORK_ID }] }, rpcs })
    const data = await getReaderPageData(WORK_ID, 1)

    expect(data).toMatchObject({ error: null, currentUserId: READER_ID, isSaved: true })
  })

  it.each([
    ['an unknown ID', WORK_ID],
    ['an ID that is not valid', 'not-a-real-id'],
  ])('reports not found, not an error, for %s', async (_label, id) => {
    useSupabase({ tables: {} })
    await expect(getReaderPageData(id, 1)).resolves.toMatchObject({ work: null, error: null })
  })

  it('keeps showing an error when the login check really fails', async () => {
    useSupabase({ authError: new Error('Supabase is down'), tables, rpcs })
    const data = await getReaderPageData(WORK_ID, 1)

    expect(data.work).toBeNull()
    expect(data.error).not.toBeNull()
  })
})

describe('viewing a profile', () => {
  it('works for a logged-out visitor, without private data', async () => {
    const { requestedTables } = useSupabase({ tables: { profiles: [author] }, rpcs })
    const data = await getProfilePageData(AUTHOR_ID)

    expect(data.error).toBeNull()
    expect(data.profile).toMatchObject({ displayName: 'Maya Santos' })
    expect(data).toMatchObject({ currentUserId: null, isFollowing: false, counts: { followers: 5, following: 2 } })
    expect(requestedTables.filter((table) => PRIVATE_TABLES.includes(table))).toEqual([])
  })

  it.each([
    ['an unknown ID', AUTHOR_ID],
    ['an ID that is not valid', 'not-a-real-id'],
  ])('reports not found, not an error, for %s', async (_label, id) => {
    useSupabase({ tables: {}, rpcs })
    await expect(getProfilePageData(id)).resolves.toMatchObject({ profile: null, error: null })
  })
})
