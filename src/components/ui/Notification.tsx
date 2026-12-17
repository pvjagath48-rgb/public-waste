import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { AlertCircle, CheckCircle2, Info, X, type LucideIcon } from 'lucide-react'

export type NotificationTone = 'success' | 'error' | 'info'

interface NotificationProps {
  open: boolean
  tone?: NotificationTone
  title: string
  message: string
  onDismiss: () => void
}

const appearance: Record<
  NotificationTone,
  { icon: LucideIcon; color: string; role: 'status' | 'alert' }
> = {
  success: { icon: CheckCircle2, color: 'text-neon', role: 'status' },
  error: { icon: AlertCircle, color: 'text-danger', role: 'alert' },
  info: { icon: Info, color: 'text-info', role: 'status' },
}

export function Notification({
  open,
  tone = 'success',
  title,
  message,
  onDismiss,
}: NotificationProps) {
  const reduceMotion = useReducedMotion()
  const { icon: Icon, color, role } = appearance[tone]

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          animate={{ opacity: 1, x: 0 }}
          className="border-line-bright bg-panel-raised fixed right-4 bottom-4 z-[70] flex w-[min(24rem,calc(100vw-2rem))] items-start gap-3 rounded-2xl border p-4 shadow-2xl shadow-black/40 sm:right-6 sm:bottom-6"
          exit={{ opacity: 0, x: reduceMotion ? 0 : 20 }}
          initial={{ opacity: 0, x: reduceMotion ? 0 : 20 }}
          role={role}
          transition={{ duration: reduceMotion ? 0 : 0.2 }}
        >
          <Icon aria-hidden="true" className={`mt-0.5 shrink-0 ${color}`} size={18} />
          <div className="min-w-0 flex-1">
            <p className="text-ink text-sm font-semibold">{title}</p>
            <p className="text-mist mt-1 text-sm leading-5">{message}</p>
          </div>
          <button
            aria-label="Dismiss notification"
            className="text-muted hover:bg-panel-soft hover:text-ink rounded-md p-1 transition"
            onClick={onDismiss}
            type="button"
          >
            <X aria-hidden="true" size={16} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
