import { useId, type InputHTMLAttributes } from 'react'

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  hint?: string
  error?: string
}

export function TextField({
  label,
  hint,
  error,
  id,
  className = '',
  ...props
}: TextFieldProps) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const descriptionId = `${inputId}-description`

  return (
    <div className="grid gap-2">
      <label className="text-mist text-sm font-medium" htmlFor={inputId}>
        {label}
        {props.required && (
          <span className="text-neon ml-1" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <input
        aria-describedby={hint || error ? descriptionId : undefined}
        aria-invalid={Boolean(error)}
        className={`bg-abyss placeholder:text-muted focus:border-neon/60 focus:ring-neon/8 text-ink min-h-11 w-full rounded-xl border px-3.5 text-sm transition outline-none focus:ring-4 disabled:cursor-not-allowed disabled:opacity-50 ${
          error ? 'border-danger/60' : 'border-line'
        } ${className}`}
        id={inputId}
        {...props}
      />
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
