import { WORK_MOODS } from '@/lib/work-taxonomy'

export function WorkMoodSelector({
  selected,
  onChange,
}: {
  selected: string[]
  onChange: (moods: string[]) => void
}) {
  const toggleMood = (mood: string) => {
    onChange(selected.includes(mood)
      ? selected.filter((item) => item !== mood)
      : [...selected, mood])
  }

  return (
    <fieldset>
      <legend className="flow-label">Mood <span className="flow-optional">(choose up to 3)</span></legend>
      <div className="flow-chips">
        {WORK_MOODS.map((mood) => {
          const active = selected.includes(mood)
          const atLimit = selected.length >= 3 && !active
          return (
            <button
              key={mood}
              type="button"
              aria-pressed={active}
              disabled={atLimit}
              onClick={() => toggleMood(mood)}
              className="sl-chip sl-chip-accent"
            >
              {mood}
            </button>
          )
        })}
      </div>
      {selected.length >= 3 && <p className="flow-hint mt-2">Hanggang tatlong mood lang ang puwedeng piliin.</p>}
    </fieldset>
  )
}
