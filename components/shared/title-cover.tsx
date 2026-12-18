import { useId } from 'react'
import { InabelPattern } from '@/components/shared/inabel-pattern'

// Stands in for a missing cover image and fills its parent, which must be `relative`.
// Hidden from screen readers because the title and author always appear next to it.
// Very small covers show only the colours and pattern (see `.title-cover` in globals.css).
export function TitleCover({ title, authorName }: { title: string; authorName?: string }) {
  const patternId = `title-cover-${useId().replace(/\W/g, '')}`

  return (
    <span aria-hidden="true" className="title-cover">
      <InabelPattern id={patternId} className="title-cover-pattern" />
      <span className="title-cover-text">
        <span className="title-cover-title">{title}</span>
        {authorName && <span className="title-cover-author">ni {authorName}</span>}
      </span>
    </span>
  )
}
