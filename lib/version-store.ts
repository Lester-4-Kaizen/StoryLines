/**
 * Chapter version history.
 *
 * Saved chapters sync through the database (see `version-store-remote.ts`), so every
 * device sees the same versions. A chapter that was never saved has no database id yet,
 * so its versions stay on this device (IndexedDB, or localStorage where IndexedDB is
 * unavailable) and move up to the database once the chapter is saved.
 * The editor only talks to `versionStore`.
 *
 * Clearing test versions: run `storylinesVersions.clear()` in the browser console while
 * the dev server runs. It removes this device's versions and the signed-in author's
 * synced ones. Or delete the `storylines-versions` database under
 * DevTools > Application > IndexedDB (device copies only).
 */

export type ChapterVersionSource = 'autosave' | 'draft' | 'publish' | 'restore' | 'manual'

export type ChapterVersion = {
  id: string
  /** The saved chapter's id, or the editor's temporary key before its first save */
  chapterId: string
  /** The work's id, or `new:<user id>` before the story's first save */
  storyId: string
  createdAt: number
  source: ChapterVersionSource
  title: string
  content: string
  wordCount: number
}

export type NewChapterVersion = Pick<ChapterVersion, 'chapterId' | 'storyId' | 'source' | 'title' | 'content'>

/** Snapshots kept per chapter; Published snapshots are always kept on top of this */
export const VERSIONS_PER_CHAPTER = 50

const DB_NAME = 'storylines-versions'
const STORE_NAME = 'versions'
const CHAPTER_INDEX = 'chapter'
const LOCAL_PREFIX = 'storylines-versions:'

export function countWords(text: string) {
  const trimmed = text.trim()
  return trimmed ? trimmed.split(/\s+/).length : 0
}

function newVersionId() {
  return `version-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

type Backend = {
  list: (storyId: string, chapterId: string) => Promise<ChapterVersion[]>
  put: (version: ChapterVersion) => Promise<void>
  get: (id: string) => Promise<ChapterVersion | undefined>
  remove: (id: string) => Promise<void>
  clear: () => Promise<void>
}

/* ---------- IndexedDB ---------- */

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

let databasePromise: Promise<IDBDatabase> | null = null

function openDatabase() {
  databasePromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE_NAME, { keyPath: 'id' })
      store.createIndex(CHAPTER_INDEX, ['storyId', 'chapterId'])
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      databasePromise = null
      reject(request.error)
    }
  })
  return databasePromise
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const database = await openDatabase()
  return requestResult(run(database.transaction(STORE_NAME, mode).objectStore(STORE_NAME)))
}

const indexedDbBackend: Backend = {
  list: async (storyId, chapterId) => {
    const rows = await withStore('readonly', (store) => store.index(CHAPTER_INDEX).getAll([storyId, chapterId]))
    return rows as ChapterVersion[]
  },
  put: async (version) => {
    await withStore('readwrite', (store) => store.put(version))
  },
  get: async (id) => (await withStore('readonly', (store) => store.get(id))) as ChapterVersion | undefined,
  remove: async (id) => {
    await withStore('readwrite', (store) => store.delete(id))
  },
  clear: async () => {
    await withStore('readwrite', (store) => store.clear())
  },
}

/* ---------- localStorage fallback ---------- */

function localKey(storyId: string, chapterId: string) {
  return `${LOCAL_PREFIX}${storyId}:${chapterId}`
}

function readLocal(key: string): ChapterVersion[] {
  try {
    const stored = window.localStorage.getItem(key)
    return stored ? (JSON.parse(stored) as ChapterVersion[]) : []
  } catch {
    return []
  }
}

function localKeys() {
  return Object.keys(window.localStorage).filter((key) => key.startsWith(LOCAL_PREFIX))
}

const localStorageBackend: Backend = {
  list: async (storyId, chapterId) => readLocal(localKey(storyId, chapterId)),
  put: async (version) => {
    const key = localKey(version.storyId, version.chapterId)
    const rows = readLocal(key).filter((row) => row.id !== version.id)
    window.localStorage.setItem(key, JSON.stringify([...rows, version]))
  },
  get: async (id) => localKeys().flatMap(readLocal).find((row) => row.id === id),
  remove: async (id) => {
    for (const key of localKeys()) {
      const rows = readLocal(key)
      if (rows.some((row) => row.id === id)) {
        window.localStorage.setItem(key, JSON.stringify(rows.filter((row) => row.id !== id)))
      }
    }
  },
  clear: async () => {
    for (const key of localKeys()) window.localStorage.removeItem(key)
  },
}

function backend(): Backend {
  return typeof indexedDB === 'undefined' ? localStorageBackend : indexedDbBackend
}

/* ---------- Database (set by version-store-remote.ts) ---------- */

export type RemoteVersions = {
  list: (storyId: string, chapterId: string) => Promise<ChapterVersion[]>
  /** Adds versions as given, keeping their times; returns them with their database ids */
  insert: (versions: Omit<ChapterVersion, 'id'>[]) => Promise<ChapterVersion[]>
  remove: (id: string) => Promise<void>
  clear: () => Promise<void>
}

/** Thrown by the remote store when the versions table does not exist yet */
export class VersionsTableMissingError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

let remote: RemoteVersions | null = null
let remoteReady = true

function syncs(storyId: string, chapterId: string) {
  return Boolean(remote && remoteReady && UUID.test(storyId) && UUID.test(chapterId))
}

/** Runs a database call; if the table is missing, switches to this device for the session */
async function tryRemote<T>(run: (store: RemoteVersions) => Promise<T>): Promise<T | undefined> {
  try {
    return await run(remote!)
  } catch (error) {
    if (!(error instanceof VersionsTableMissingError)) throw error
    remoteReady = false
    return undefined
  }
}

/** Uploads a saved chapter's device versions, then removes them from the device */
async function uploadDeviceVersions(storyId: string, chapterId: string) {
  const local = await backend().list(storyId, chapterId)
  if (!local.length) return
  const uploaded = await tryRemote((store) => store.insert(local.map(({ id: _id, ...version }) => version)))
  if (!uploaded) return
  for (const row of local) await backend().remove(row.id)
}

/* ---------- Public API ---------- */

function newestFirst(rows: ChapterVersion[]) {
  return [...rows].sort((a, b) => b.createdAt - a.createdAt)
}

/** Drops the oldest snapshots past the limit, keeping every Published one */
async function prune(storyId: string, chapterId: string) {
  const rows = newestFirst(await backend().list(storyId, chapterId))
  const extra = rows.filter((row) => row.source !== 'publish').slice(VERSIONS_PER_CHAPTER)
  for (const row of extra) await backend().remove(row.id)
}

export const versionStore = {
  /** Connects the database; until then (and in tests) versions stay on this device */
  setRemote: (store: RemoteVersions | null) => {
    remote = store
    remoteReady = true
  },

  /** True when this chapter's versions sync across devices */
  isSynced: (storyId: string, chapterId: string) => syncs(storyId, chapterId),

  /** A chapter's snapshots, newest first */
  list: async (storyId: string, chapterId: string): Promise<ChapterVersion[]> => {
    if (syncs(storyId, chapterId)) {
      await uploadDeviceVersions(storyId, chapterId)
      const rows = await tryRemote((store) => store.list(storyId, chapterId))
      if (rows) return newestFirst(rows)
    }
    return newestFirst(await backend().list(storyId, chapterId))
  },

  /** Saves a snapshot, unless it matches the newest one. Returns the snapshot, or null when skipped. */
  add: async (input: NewChapterVersion): Promise<ChapterVersion | null> => {
    const [latest] = await versionStore.list(input.storyId, input.chapterId)
    if (latest && latest.title === input.title && latest.content === input.content) return null
    const version: Omit<ChapterVersion, 'id'> = {
      ...input,
      createdAt: Date.now(),
      wordCount: countWords(input.content),
    }
    if (syncs(input.storyId, input.chapterId)) {
      // The database keeps the newest 50 itself
      const saved = await tryRemote((store) => store.insert([version]))
      if (saved?.[0]) return saved[0]
    }
    const local = { ...version, id: newVersionId() }
    await backend().put(local)
    await prune(input.storyId, input.chapterId)
    return local
  },

  remove: async (id: string) => {
    if (remote && remoteReady && UUID.test(id)) await tryRemote((store) => store.remove(id))
    else await backend().remove(id)
  },

  /** Deletes every version of one chapter, wherever it is kept */
  removeChapter: async (storyId: string, chapterId: string) => {
    for (const version of await versionStore.list(storyId, chapterId)) await versionStore.remove(version.id)
  },

  /** Moves a chapter's snapshots to new keys, e.g. once a new chapter gets its saved id */
  rekey: async (from: { storyId: string; chapterId: string }, to: { storyId: string; chapterId: string }) => {
    if (from.storyId === to.storyId && from.chapterId === to.chapterId) return
    const rows = await backend().list(from.storyId, from.chapterId)
    for (const row of rows) {
      await backend().remove(row.id)
      await backend().put({ ...row, storyId: to.storyId, chapterId: to.chapterId })
    }
  },

  /** Removes every snapshot on this device, and the signed-in author's synced ones */
  clear: async () => {
    await backend().clear()
    if (remote && remoteReady) await tryRemote((store) => store.clear())
  },
}

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  ;(window as unknown as { storylinesVersions: typeof versionStore }).storylinesVersions = versionStore
}
