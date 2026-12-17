import { ChevronDown } from 'lucide-react'
import { useId, type SelectHTMLAttributes } from 'react'

export interface SelectOption {
  label: string
  value: string
}

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string
  options: SelectOption[]
  placeholder?: string
  hint?: string
  error?: string
}

export function SelectField({
  label,
  options,
  placeholder,
  hint,
  error,
  id,
  className = '',
  ...props
}: SelectFieldProps) {
  const generatedId = useId()
  const selectId = id ?? generatedId
  const descriptionId = `${selectId}-description`

  return (
    <div className="grid gap-2">
      <label className="text-mist text-sm font-medium" htmlFor={selectId}>
        {label}
        {props.required && (
          <span aria-hidden="true" className="text-neon ml-1">
            *
          </span>
        )}
      </label>
      <span className="relative">
        <select
          aria-describedby={hint || error ? descriptionId : undefined}
          aria-invalid={Boolean(error)}
          className={`bg-abyss focus:border-neon/60 focus:ring-neon/8 text-ink min-h-11 w-full appearance-none rounded-xl border px-3.5 pr-10 text-sm transition outline-none focus:ring-4 disabled:cursor-not-allowed disabled:opacity-50 ${
            error ? 'border-danger/60' : 'border-line'
          } ${className}`}
          id={selectId}
          {...props}
        >
          {placeholder && (
            <option disabled value="">
              {placeholder}
            </option>
          )}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="text-muted pointer-events-none absolute top-1/2 right-3 -translate-y-1/2"
          size={16}
        />
      </span>
      {(hint || error) && (
        <p
          className={`text-xs leading-relaxed ${error ? 'text-danger' : 'text-muted'}`}
          id={descriptionId}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  )
}
