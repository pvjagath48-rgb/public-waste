import { Bell, CheckCheck, Clock3 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  listCitizenNotifications,
  getNotificationPreferences,
  markAllCitizenNotificationsRead,
  markCitizenNotificationRead,
  subscribeToUserNotifications,
  updateNotificationPreferences,
  type NotificationPreferences,
  type CitizenNotification,
} from '../../services/citizenService.ts'
import { getFriendlyAuthError } from '../../services/authErrors.ts'
import { Button } from '../ui/Button.tsx'
import { StatusBadge } from '../ui/StatusBadge.tsx'

export function NotificationBell({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState<'all' | 'unread'>('all')
  const [notifications, setNotifications] = useState<CitizenNotification[]>([])
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null)
  const [showPreferences, setShowPreferences] = useState(false)
  const unread = notifications.filter((notification) => !notification.is_read).length

  useEffect(() => {
    let active = true
    void listCitizenNotifications(userId)
      .then((items) => {
        if (active) {
          setNotifications(items)
          setError(null)
        }
      })
      .catch((requestError: unknown) => {
        if (active) setError(getFriendlyAuthError(requestError))
      })
    return () => {
      active = false
    }
  }, [revision, userId])
  useEffect(() => {
    void getNotificationPreferences(userId)
      .then(setPreferences)
      .catch((requestError: unknown) => setError(getFriendlyAuthError(requestError)))
  }, [userId])
  useEffect(
    () => subscribeToUserNotifications(userId, () => setRevision((value) => value + 1)),
    [userId],
  )

  const visible = useMemo(
    () =>
      filter === 'unread'
        ? notifications.filter((notification) => !notification.is_read)
        : notifications,
    [filter, notifications],
  )
  async function markRead(notification: CitizenNotification) {
    if (notification.is_read || busy) return
    setBusy(true)
    try {
      await markCitizenNotificationRead(userId, notification.id)
      setNotifications((items) =>
        items.map((item) =>
          item.id === notification.id ? { ...item, is_read: true } : item,
        ),
      )
    } catch (requestError) {
      setError(getFriendlyAuthError(requestError))
    } finally {
      setBusy(false)
    }
  }
  async function markAll() {
    if (!unread || busy) return
    setBusy(true)
    try {
      await markAllCitizenNotificationsRead(userId)
      setNotifications((items) => items.map((item) => ({ ...item, is_read: true })))
    } catch (requestError) {
      setError(getFriendlyAuthError(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="relative">
      <button
        aria-expanded={open}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        className="border-line bg-panel text-mist hover:border-neon/30 hover:text-neon relative flex size-10 items-center justify-center rounded-xl border transition"
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        <Bell aria-hidden="true" size={18} />
        {unread > 0 && (
          <span className="bg-neon text-void absolute -top-1 -right-1 flex min-w-5 items-center justify-center rounded-full px-1 text-[0.62rem] font-bold">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          className="border-line bg-panel-raised absolute top-12 right-0 z-50 w-[min(23rem,calc(100vw-2rem))] rounded-2xl border p-3 shadow-2xl shadow-black/50"
          role="dialog"
        >
          <div className="flex items-center justify-between gap-3 px-2 py-1">
            <div>
              <p className="text-ink font-semibold">Notifications</p>
              <p className="text-muted text-xs">{unread} unread</p>
            </div>
            <Button
              disabled={!unread || busy}
              leadingIcon={<CheckCheck size={14} />}
              onClick={() => void markAll()}
              size="sm"
              variant="ghost"
            >
              Mark all
            </Button>
          </div>
          <div className="mt-3 flex gap-2 px-2">
            <button
              className={`rounded-lg px-2 py-1 text-xs ${filter === 'all' ? 'bg-neon/[0.1] text-neon' : 'text-muted'}`}
              onClick={() => setFilter('all')}
              type="button"
            >
              All
            </button>
            <button
              className={`rounded-lg px-2 py-1 text-xs ${filter === 'unread' ? 'bg-neon/[0.1] text-neon' : 'text-muted'}`}
              onClick={() => setFilter('unread')}
              type="button"
            >
              Unread
            </button>
          </div>
          <button
            className="text-neon px-2 pt-3 text-left text-xs font-semibold"
            onClick={() => setShowPreferences((value) => !value)}
            type="button"
          >
            {showPreferences ? 'Hide preferences' : 'Notification preferences'}
          </button>
          {showPreferences && preferences && (
            <div className="border-line mt-2 grid gap-2 border-y px-2 py-3">
              {(
                [
                  ['complaint_updates', 'Complaint updates'],
                  ['task_assignments', 'Task assignments'],
                  ['schedule_updates', 'Schedule updates'],
                  ['system_alerts', 'System alerts'],
                ] as const
              ).map(([key, label]) => (
                <label className="text-mist flex items-center gap-2 text-xs" key={key}>
                  <input
                    checked={preferences[key]}
                    onChange={(event) => {
                      const next = { ...preferences, [key]: event.currentTarget.checked }
                      setPreferences(next)
                      void updateNotificationPreferences(next).catch(
                        (requestError: unknown) =>
                          setError(getFriendlyAuthError(requestError)),
                      )
                    }}
                    type="checkbox"
                  />
                  {label}
                </label>
              ))}
            </div>
          )}
          {error && <p className="text-danger px-2 pt-3 text-xs">{error}</p>}
          <div className="mt-2 max-h-96 overflow-y-auto">
            {visible.length ? (
              visible.map((notification) => (
                <div
                  className={`border-line border-b px-2 py-3 last:border-0 ${notification.is_read ? 'opacity-70' : ''}`}
                  key={notification.id}
                >
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-ink text-sm font-semibold">
                          {notification.title}
                        </p>
                        {!notification.is_read && (
                          <StatusBadge tone="info">New</StatusBadge>
                        )}
                      </div>
                      <p className="text-mist mt-1 text-xs leading-5">
                        {notification.message}
                      </p>
                      <p className="text-muted mt-2 flex items-center gap-1 text-[0.68rem]">
                        <Clock3 size={11} />
                        {new Date(notification.created_at).toLocaleString()}
                      </p>
                    </div>
                    {!notification.is_read && (
                      <Button
                        disabled={busy}
                        onClick={() => void markRead(notification)}
                        size="sm"
                        variant="ghost"
                      >
                        Read
                      </Button>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <p className="text-muted px-2 py-8 text-center text-xs">
                No notifications in this view.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
