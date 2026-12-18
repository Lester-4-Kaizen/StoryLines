// One large nested diamond for the corner of a card. Decorative.
export function InabelDiamond({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 120 120" fill="none" stroke="currentColor" strokeWidth="5" aria-hidden="true">
      <path d="M60 4 116 60 60 116 4 60Z M60 28 92 60 60 92 28 60Z M60 48 72 60 60 72 48 60Z" />
    </svg>
  )
}

// Decorative nested diamonds, based on inabel weaving.
export function InabelPattern({ id, className }: { id: string; className: string }) {
  return (
    <svg className={className} aria-hidden="true">
      <defs>
        <pattern id={id} width="36" height="36" patternUnits="userSpaceOnUse">
          <path
            d="M18 2 34 18 18 34 2 18Z M18 10 26 18 18 26 10 18Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  )
}
