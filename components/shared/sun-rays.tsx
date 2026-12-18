const SUN_RAYS = Array.from({ length: 16 }, (_, index) => index * 22.5)

// Decorative sun with 16 rays. In dark mode it becomes a crescent moon with two stars.
export function SunRays({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 200 200" aria-hidden="true">
      <g className="light-only">
        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          {SUN_RAYS.map((angle) => (
            <line key={angle} x1="100" y1="30" x2="100" y2="4" transform={`rotate(${angle} 100 100)`} />
          ))}
        </g>
        <circle cx="100" cy="100" r="40" fill="currentColor" opacity="0.5" />
      </g>
      {/* Kept in the lower left, because the cards crop the top and right */}
      <g className="dark-only" fill="currentColor">
        <path d="M50 117A40 40 0 1 0 103 64A38 38 0 0 1 50 117Z" />
        <path d="M34 84Q35 91 42 92Q35 93 34 100Q33 93 26 92Q33 91 34 84Z" />
        <path d="M62 68Q63 74 69 75Q63 76 62 82Q61 76 55 75Q61 74 62 68Z" />
      </g>
    </svg>
  )
}
