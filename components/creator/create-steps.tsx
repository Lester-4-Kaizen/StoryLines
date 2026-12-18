import { Check } from 'lucide-react'

const STEPS = ['Format', 'Details', 'Write']

// Shows where the writer is when starting a new work. `current` counts from 1.
export function CreateSteps({ current }: { current: number }) {
  return (
    <ol aria-label="Steps" className="create-steps">
      {STEPS.map((label, index) => {
        const step = index + 1
        const done = step < current
        return (
          <li
            key={label}
            aria-current={step === current ? 'step' : undefined}
            className={`create-step ${done ? 'create-step-done' : ''}`}
          >
            <span className="create-step-mark">
              {done ? <Check aria-label="Done" /> : step}
            </span>
            {label}
          </li>
        )
      })}
    </ol>
  )
}
