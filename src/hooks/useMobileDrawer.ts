import { useEffect, type RefObject } from 'react'

interface UseMobileDrawerOptions {
  isOpen: boolean
  onClose: () => void
  drawerId: string
  triggerRef?: RefObject<HTMLElement | null>
  trapFocus?: boolean
  lockScroll?: boolean
}

const focusableSelector =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function useMobileDrawer({
  isOpen,
  onClose,
  drawerId,
  triggerRef,
  trapFocus = true,
  lockScroll = true,
}: UseMobileDrawerOptions): void {
  useEffect(() => {
    if (!isOpen) return

    const trigger = triggerRef?.current ?? null
    const drawer = document.getElementById(drawerId)
    const firstFocusable = drawer?.querySelector<HTMLElement>(focusableSelector)
    firstFocusable?.focus()

    const previousOverflow = document.body.style.overflow
    if (lockScroll) {
      document.body.style.overflow = 'hidden'
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose()
        return
      }
      if (!trapFocus || event.key !== 'Tab' || !drawer) return

      const focusables = drawer.querySelectorAll<HTMLElement>(focusableSelector)
      const firstElement = focusables.item(0)
      const lastElement = focusables.item(focusables.length - 1)

      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault()
        lastElement?.focus()
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault()
        firstElement?.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      if (lockScroll) {
        document.body.style.overflow = previousOverflow
      }
      document.removeEventListener('keydown', handleKeyDown)
      trigger?.focus()
    }
  }, [drawerId, isOpen, lockScroll, onClose, trapFocus, triggerRef])
}
