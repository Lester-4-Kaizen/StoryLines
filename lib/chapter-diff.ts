import { diffArrays, diffWordsWithSpace } from 'diff'
import { countWords } from '@/lib/version-store'

/**
 * Word-level diff of two chapter texts, paragraph by paragraph.
 * The result holds plain text only, so it is always rendered as text, never as HTML.
 */

export type DiffPart = {
  kind: 'same' | 'added' | 'removed'
  text: string
}

export type DiffBlock = {
  /** `added` / `removed`: a whole paragraph; `changed`: words inside it differ */
  kind: 'same' | 'changed' | 'added' | 'removed'
  /** Every token in reading order; side by side shows the old and new parts in separate columns */
  parts: DiffPart[]
}

export type ChapterDiff = {
  title: DiffBlock
  blocks: DiffBlock[]
  addedWords: number
  removedWords: number
}

/** Paragraphs are separated by blank lines; single line breaks stay inside a paragraph */
export function splitParagraphs(text: string) {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
}

/** Strips any HTML tags so only the words are compared */
export function plainText(text: string) {
  return text.replace(/<[^>]*>/g, '')
}

function wordBlock(oldText: string, newText: string): DiffBlock {
  if (oldText === newText) return { kind: 'same', parts: [{ kind: 'same', text: newText }] }
  const parts: DiffPart[] = diffWordsWithSpace(oldText, newText).map((change) => ({
    kind: change.added ? 'added' : change.removed ? 'removed' : 'same',
    text: change.value,
  }))
  return { kind: 'changed', parts }
}

/**
 * Lines up paragraphs first, then compares words inside paragraphs that changed.
 * Paragraph pairs are diffed one at a time through `step`, so long chapters can
 * be spread over several tasks.
 */
export function planChapterDiff(oldText: string, newText: string) {
  const oldParagraphs = splitParagraphs(plainText(oldText))
  const newParagraphs = splitParagraphs(plainText(newText))
  const tasks: (() => DiffBlock)[] = []
  const changes = diffArrays(oldParagraphs, newParagraphs)

  for (let index = 0; index < changes.length; index += 1) {
    const change = changes[index]
    const next = changes[index + 1]
    if (change.removed && next?.added) {
      // A removal followed by an addition: pair the paragraphs up and compare their words
      const removed = change.value
      const added = next.value
      const paired = Math.min(removed.length, added.length)
      for (let pair = 0; pair < paired; pair += 1) {
        tasks.push(() => wordBlock(removed[pair], added[pair]))
      }
      for (const paragraph of removed.slice(paired)) {
        tasks.push(() => ({ kind: 'removed', parts: [{ kind: 'removed', text: paragraph }] }))
      }
      for (const paragraph of added.slice(paired)) {
        tasks.push(() => ({ kind: 'added', parts: [{ kind: 'added', text: paragraph }] }))
      }
      index += 1
    } else {
      const kind = change.added ? 'added' : change.removed ? 'removed' : 'same'
      for (const paragraph of change.value) {
        tasks.push(() => ({ kind, parts: [{ kind, text: paragraph }] }))
      }
    }
  }
  return tasks
}

export function summarize(title: DiffBlock, blocks: DiffBlock[]): ChapterDiff {
  let addedWords = 0
  let removedWords = 0
  for (const part of [title, ...blocks].flatMap((block) => block.parts)) {
    if (part.kind === 'added') addedWords += countWords(part.text)
    if (part.kind === 'removed') removedWords += countWords(part.text)
  }
  return { title, blocks, addedWords, removedWords }
}

/** The whole diff at once; fine for short texts and tests */
export function diffChapter(
  oldVersion: { title: string; content: string },
  newVersion: { title: string; content: string },
): ChapterDiff {
  const title = wordBlock(oldVersion.title.trim(), newVersion.title.trim())
  return summarize(title, planChapterDiff(oldVersion.content, newVersion.content).map((task) => task()))
}

/**
 * The same diff, computed in slices of about 16ms between browser tasks.
 * Returns a function that cancels the work.
 */
export function diffChapterInChunks(
  oldVersion: { title: string; content: string },
  newVersion: { title: string; content: string },
  onDone: (diff: ChapterDiff) => void,
) {
  let cancelled = false
  const title = wordBlock(oldVersion.title.trim(), newVersion.title.trim())
  const tasks = planChapterDiff(oldVersion.content, newVersion.content)
  const blocks: DiffBlock[] = []
  let next = 0

  const work = () => {
    if (cancelled) return
    const sliceEnd = performance.now() + 16
    while (next < tasks.length && performance.now() < sliceEnd) {
      blocks.push(tasks[next]())
      next += 1
    }
    if (next < tasks.length) window.setTimeout(work, 0)
    else onDone(summarize(title, blocks))
  }
  window.setTimeout(work, 0)
  return () => {
    cancelled = true
  }
}
