import { ChevronDown } from 'lucide-react'

export function FieldSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: string[]
}) {
  return (
    <label className="flow-label">
      {label}
      <span className="flow-select">
        <select value={value} onChange={(e) => onChange(e.target.value)} className="flow-input">
          {options.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" />
      </span>
    </label>
  )
}
