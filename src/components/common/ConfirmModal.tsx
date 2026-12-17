import { Button } from '../ui/Button.tsx'
import { Modal } from '../ui/Modal.tsx'

interface ConfirmModalProps {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'primary' | 'danger' | 'secondary'
  busy?: boolean
  onConfirm: () => void
  onClose: () => void
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  busy = false,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  return (
    <Modal description={description} onClose={onClose} open={open} title={title}>
      <div className="flex flex-wrap justify-end gap-2 pt-2">
        <Button disabled={busy} onClick={onClose} size="sm" variant="secondary">
          {cancelLabel}
        </Button>
        <Button loading={busy} onClick={onConfirm} size="sm" variant={variant}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  )
}
