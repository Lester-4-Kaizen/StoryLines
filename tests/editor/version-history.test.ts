import { beforeEach, describe, expect, it } from 'vitest'
import { diffChapter, splitParagraphs } from '../../lib/chapter-diff'
import { VERSIONS_PER_CHAPTER, versionStore, VersionsTableMissingError, type ChapterVersion, type RemoteVersions } from '../../lib/version-store'

/** A small in-memory localStorage; data lives in own properties, methods on the prototype */
class MemoryStorage {
  getItem(key: string) {
    return Object.prototype.hasOwnProperty.call(this, key) ? (this as unknown as Record<string, string>)[key] : null
  }
  setItem(key: string, value: string) {
    ;(this as unknown as Record<string, string>)[key] = String(value)
  }
  removeItem(key: string) {
    delete (this as unknown as Record<string, string>)[key]
  }
}

describe('chapter diff', () => {
  it('splits paragraphs on blank lines and keeps single line breaks', () => {
    expect(splitParagraphs('One\nstill one\n\nTwo\r\n\r\nThree')).toEqual(['One\nstill one', 'Two', 'Three'])
  })

  it('marks replaced words inside a paragraph', () => {
    const diff = diffChapter({ title: 'A', content: 'The old house stood.' }, { title: 'A', content: 'The new house stood.' })
    expect(diff.blocks).toHaveLength(1)
    expect(diff.blocks[0].kind).toBe('changed')
    expect(diff.blocks[0].parts.filter((part) => part.kind === 'removed').map((part) => part.text.trim())).toEqual(['old'])
    expect(diff.blocks[0].parts.filter((part) => part.kind === 'added').map((part) => part.text.trim())).toEqual(['new'])
    expect(diff.addedWords).toBe(1)
    expect(diff.removedWords).toBe(1)
  })

  it('treats whole new and deleted paragraphs as added or removed blocks', () => {
    const diff = diffChapter(
      { title: 'A', content: 'Kept.\n\nGone for good.' },
      { title: 'A', content: 'Kept.\n\nGone for good.\n\nA brand new ending.' },
    )
    expect(diff.blocks.map((block) => block.kind)).toEqual(['same', 'same', 'added'])
    expect(diff.addedWords).toBe(4)

    const removed = diffChapter({ title: 'A', content: 'Kept.\n\nCut me.' }, { title: 'A', content: 'Kept.' })
    expect(removed.blocks.map((block) => block.kind)).toEqual(['same', 'removed'])
    expect(removed.removedWords).toBe(2)
  })

  it('compares words only, never markup', () => {
    const diff = diffChapter({ title: 'A', content: '<b>Hello</b> world' }, { title: 'A', content: 'Hello world' })
    expect(diff.blocks[0].kind).toBe('same')
  })

  it('diffs the chapter title too', () => {
    const diff = diffChapter({ title: 'Ang Banig', content: '' }, { title: 'Ang Lumang Banig', content: '' })
    expect(diff.title.kind).toBe('changed')
    expect(diff.addedWords).toBe(1)
  })
})

describe('version store (localStorage fallback)', () => {
  beforeEach(() => {
    ;(globalThis as unknown as { window: { localStorage: MemoryStorage } }).window = { localStorage: new MemoryStorage() }
  })

  const base = { storyId: 'story-1', chapterId: 'chapter-1', title: 'One' }

  it('skips a snapshot identical to the newest one', async () => {
    expect(await versionStore.add({ ...base, source: 'draft', content: 'Hello' })).not.toBeNull()
    expect(await versionStore.add({ ...base, source: 'autosave', content: 'Hello' })).toBeNull()
    expect(await versionStore.list('story-1', 'chapter-1')).toHaveLength(1)
  })

  it('keeps the newest snapshots per chapter and every Published one', async () => {
    await versionStore.add({ ...base, source: 'publish', content: 'published text' })
    for (let index = 0; index < VERSIONS_PER_CHAPTER + 5; index += 1) {
      await versionStore.add({ ...base, source: 'autosave', content: `draft ${index}` })
    }
    const rows = await versionStore.list('story-1', 'chapter-1')
    expect(rows.filter((row) => row.source !== 'publish')).toHaveLength(VERSIONS_PER_CHAPTER)
    expect(rows.some((row) => row.source === 'publish')).toBe(true)
  })

  it('moves snapshots to a chapter’s saved id', async () => {
    await versionStore.add({ ...base, chapterId: 'temp-key', source: 'manual', content: 'Draft' })
    await versionStore.rekey({ storyId: 'story-1', chapterId: 'temp-key' }, { storyId: 'story-1', chapterId: 'saved-id' })
    expect(await versionStore.list('story-1', 'temp-key')).toHaveLength(0)
    expect(await versionStore.list('story-1', 'saved-id')).toHaveLength(1)
  })
})

describe('version store (synced through the database)', () => {
  const storyId = '11111111-1111-4111-8111-111111111111'
  const chapterId = '22222222-2222-4222-8222-222222222222'
  let rows: ChapterVersion[]
  let tableExists: boolean

  const fakeRemote: RemoteVersions = {
    list: async (story, chapter) => {
      if (!tableExists) throw new VersionsTableMissingError('missing')
      return rows.filter((row) => row.storyId === story && row.chapterId === chapter)
    },
    insert: async (versions) => {
      if (!tableExists) throw new VersionsTableMissingError('missing')
      const saved = versions.map((version, index) => ({ ...version, id: `33333333-3333-4333-8333-${String(rows.length + index).padStart(12, '0')}` }))
      rows.push(...saved)
      return saved
    },
    remove: async (id) => {
      rows = rows.filter((row) => row.id !== id)
    },
    clear: async () => {
      rows = []
    },
  }

  beforeEach(() => {
    ;(globalThis as unknown as { window: { localStorage: MemoryStorage } }).window = { localStorage: new MemoryStorage() }
    rows = []
    tableExists = true
    versionStore.setRemote(fakeRemote)
  })

  it('saves versions of saved chapters to the database', async () => {
    await versionStore.add({ storyId, chapterId, source: 'draft', title: 'One', content: 'Synced text' })
    expect(rows).toHaveLength(1)
    expect(versionStore.isSynced(storyId, chapterId)).toBe(true)
  })

  it('keeps versions of unsaved chapters on the device, then uploads them once the chapter is saved', async () => {
    await versionStore.add({ storyId, chapterId: 'chapter-temp-key', source: 'autosave', title: 'One', content: 'Local text' })
    expect(rows).toHaveLength(0)
    await versionStore.rekey({ storyId, chapterId: 'chapter-temp-key' }, { storyId, chapterId })
    const listed = await versionStore.list(storyId, chapterId)
    expect(listed.map((row) => row.content)).toEqual(['Local text'])
    expect(rows).toHaveLength(1)
  })

  it('falls back to the device while the table does not exist', async () => {
    tableExists = false
    await versionStore.add({ storyId, chapterId, source: 'manual', title: 'One', content: 'Offline text' })
    expect((await versionStore.list(storyId, chapterId)).map((row) => row.content)).toEqual(['Offline text'])
    versionStore.setRemote(null)
  })
})
