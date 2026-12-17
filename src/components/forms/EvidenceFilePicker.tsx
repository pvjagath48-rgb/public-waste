import { Paperclip, X } from 'lucide-react'
import { LocalImagePreviews } from '../common/LocalImagePreviews.tsx'

interface EvidenceFilePickerProps {
  label: string
  hint?: string
  accept?: string
  multiple?: boolean
  maxFiles?: number
  files: File[]
  onFilesChange: (files: File[]) => void
  onClear?: () => void
  error?: string
}

export function EvidenceFilePicker({
  label,
  hint,
  accept = 'image/jpeg,image/png,image/webp,image/heic,image/heif',
  multiple = false,
  maxFiles = 5,
  files,
  onFilesChange,
  onClear,
  error,
}: EvidenceFilePickerProps) {
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-ink text-sm font-medium">{label}</span>
        {files.length > 0 && onClear && (
          <button
            className="text-muted hover:text-ink inline-flex items-center gap-1 text-xs font-medium transition"
            onClick={onClear}
            type="button"
          >
            <X aria-hidden="true" size={13} />
            Clear ({files.length})
          </button>
        )}
      </div>

      <label className="border-line-bright bg-panel-raised text-ink hover:border-neon/50 inline-flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-dashed px-4 py-2.5 text-sm transition">
        <Paperclip aria-hidden="true" className="text-neon shrink-0" size={16} />
        <span className="truncate">
          {files.length > 0
            ? `${files.length} image${files.length === 1 ? '' : 's'} selected`
            : multiple
              ? `Choose up to ${maxFiles} photos`
              : 'Choose image file'}
        </span>
        <input
          accept={accept}
          className="sr-only"
          multiple={multiple}
          onChange={(event) => {
            const chosen = Array.from(event.currentTarget.files ?? []).slice(0, maxFiles)
            onFilesChange(chosen)
          }}
          type="file"
        />
      </label>

      {hint && <p className="text-muted text-xs">{hint}</p>}
      {error && (
        <p className="text-danger text-xs" role="alert">
          {error}
        </p>
      )}
      {files.length > 0 && <LocalImagePreviews files={files} label={label} />}
    </div>
  )
}
