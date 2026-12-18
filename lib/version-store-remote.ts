import { getSupabaseClient } from '@/lib/supabase'
import { isSupabaseConfigured } from '@/lib/supabase/config'
import { versionStore, VersionsTableMissingError, type ChapterVersion, type RemoteVersions } from '@/lib/version-store'

/**
 * Syncs chapter versions through the `creator_chapter_versions` table.
 * Importing this file connects it; until the table exists, versions stay on the device.
 */

const TABLE = 'creator_chapter_versions'
const COLUMNS = 'id, work_id, chapter_id, source, title, content, word_count, created_at'
/** The newest 50 plus every Published version; this is a safe upper bound */
const LIST_LIMIT = 300

type VersionRow = {
  id: string
  work_id: string
  chapter_id: string
  source: ChapterVersion['source']
  title: string
  content: string
  word_count: number
  created_at: string
}

function toVersion(row: VersionRow): ChapterVersion {
  return {
    id: row.id,
    storyId: row.work_id,
    chapterId: row.chapter_id,
    source: row.source,
    title: row.title,
    content: row.content,
    wordCount: row.word_count,
    createdAt: Date.parse(row.created_at),
  }
}

/** The table is missing until its migration runs */
function check(error: { code?: string; message: string } | null) {
  if (!error) return
  if (error.code === 'PGRST205' || error.code === '42P01') throw new VersionsTableMissingError(error.message)
  throw new Error(error.message)
}

const remoteVersions: RemoteVersions = {
  list: async (storyId, chapterId) => {
    const { data, error } = await getSupabaseClient()
      .from(TABLE)
      .select(COLUMNS)
      .eq('work_id', storyId)
      .eq('chapter_id', chapterId)
      .order('created_at', { ascending: false })
      .limit(LIST_LIMIT)
    check(error)
    return (data as VersionRow[]).map(toVersion)
  },

  insert: async (versions) => {
    const { data, error } = await getSupabaseClient()
      .from(TABLE)
      .insert(versions.map((version) => ({
        work_id: version.storyId,
        chapter_id: version.chapterId,
        source: version.source,
        title: version.title,
        content: version.content,
        word_count: version.wordCount,
        created_at: new Date(version.createdAt).toISOString(),
      })))
      .select(COLUMNS)
    check(error)
    return (data as VersionRow[]).map(toVersion)
  },

  remove: async (id) => {
    const { error } = await getSupabaseClient().from(TABLE).delete().eq('id', id)
    check(error)
  },

  // Row level security limits this to the signed-in author's own versions
  clear: async () => {
    const { error } = await getSupabaseClient().from(TABLE).delete().not('id', 'is', null)
    check(error)
  },
}

if (isSupabaseConfigured) versionStore.setRemote(remoteVersions)
