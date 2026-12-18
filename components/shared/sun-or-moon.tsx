import { Sun } from 'lucide-react'

export function CrescentMoon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
      <path d="M17 3v2M16 4h2" strokeWidth="1.6" />
    </svg>
  )
}

// Decorative icon: a sun in light mode, a crescent moon in dark mode. CSS shows one of the two.
export function SunOrMoon({ className = '' }: { className?: string }) {
  return (
    <>
      <Sun className={`light-only ${className}`} aria-hidden="true" />
      <CrescentMoon className={`dark-only ${className}`} />
    </>
  )
}
