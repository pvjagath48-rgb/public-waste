import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Menu, X } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useMobileDrawer } from '../../hooks/useMobileDrawer.ts'
import { BrandMark } from './BrandMark.tsx'

interface PortalDrawerShellProps {
  drawerId: string
  brandTo: string
  brandSubtitle: string
  headerBreadcrumb: ReactNode
  headerActions: ReactNode
  renderNavigation: (onNavigate?: () => void) => ReactNode
  sidebarFooter?: ReactNode
  mobileFooter?: ReactNode
  pageFooter: ReactNode
  mobileOpen: boolean
  onOpenMobile: () => void
  onCloseMobile: () => void
  openLabel?: string
  closeLabel?: string
}

export function PortalDrawerShell({
  drawerId,
  brandTo,
  brandSubtitle,
  headerBreadcrumb,
  headerActions,
  renderNavigation,
  sidebarFooter,
  mobileFooter,
  pageFooter,
  mobileOpen,
  onOpenMobile,
  onCloseMobile,
  openLabel = 'Open navigation menu',
  closeLabel = 'Close navigation menu',
}: PortalDrawerShellProps) {
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const location = useLocation()
  const reduceMotion = useReducedMotion()

  useMobileDrawer({
    isOpen: mobileOpen,
    onClose: onCloseMobile,
    drawerId,
    triggerRef: menuButtonRef,
  })

  return (
    <div className="bg-void text-ink min-h-screen lg:pl-[17rem]">
      <aside className="border-line bg-panel/95 fixed inset-y-0 left-0 z-40 hidden w-[17rem] flex-col border-r px-5 py-6 backdrop-blur-xl lg:flex">
        <BrandMark subtitle={brandSubtitle} to={brandTo} />
        {renderNavigation()}
        {sidebarFooter && <div className="mt-auto">{sidebarFooter}</div>}
      </aside>

      <header className="border-line/80 bg-panel/90 sticky top-0 z-30 border-b px-4 backdrop-blur-xl sm:px-7 lg:px-10">
        <div className="flex min-h-[4.5rem] items-center justify-between gap-3">
          <div className="flex items-center gap-3 lg:hidden">
            <button
              aria-controls={drawerId}
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? closeLabel : openLabel}
              className="border-line bg-panel text-mist hover:border-line-bright hover:text-ink flex size-10 items-center justify-center rounded-xl border transition"
              onClick={mobileOpen ? onCloseMobile : onOpenMobile}
              ref={menuButtonRef}
              type="button"
            >
              {mobileOpen ? <X size={19} /> : <Menu size={19} />}
            </button>
            <BrandMark compact subtitle={brandSubtitle} to={brandTo} />
          </div>
          {headerBreadcrumb}
          <div className="ml-auto flex items-center gap-2 sm:gap-3">{headerActions}</div>
        </div>
      </header>

      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm lg:hidden"
            exit={{ opacity: 0 }}
            initial={{ opacity: 0 }}
            onClick={onCloseMobile}
            role="presentation"
            transition={{ duration: reduceMotion ? 0 : 0.18 }}
          >
            <motion.aside
              animate={{ x: 0 }}
              aria-label="Mobile navigation"
              aria-modal="true"
              className="border-line bg-panel flex h-full w-[min(21rem,88vw)] flex-col border-r p-5 shadow-2xl"
              exit={{ x: reduceMotion ? 0 : '-100%' }}
              id={drawerId}
              initial={{ x: reduceMotion ? 0 : '-100%' }}
              onClick={(event) => event.stopPropagation()}
              role="dialog"
              transition={{ duration: reduceMotion ? 0 : 0.24, ease: 'easeOut' }}
            >
              <div className="flex items-center justify-between">
                <BrandMark compact subtitle={brandSubtitle} to={brandTo} />
                <button
                  aria-label={closeLabel}
                  className="border-line text-mist hover:text-ink flex size-10 items-center justify-center rounded-xl border"
                  onClick={onCloseMobile}
                  type="button"
                >
                  <X size={18} />
                </button>
              </div>
              {renderNavigation(onCloseMobile)}
              {mobileFooter}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mx-auto flex min-h-[calc(100vh-4.5rem)] max-w-[1440px] flex-col px-4 py-7 sm:px-7 sm:py-9 lg:px-10 lg:py-11">
        <AnimatePresence mode="wait" initial={false}>
          <motion.main
            animate={{ opacity: 1, y: 0 }}
            className="flex-1"
            exit={{ opacity: 0, y: reduceMotion ? 0 : -5 }}
            initial={{ opacity: 0, y: reduceMotion ? 0 : 8 }}
            key={location.pathname}
            transition={{ duration: reduceMotion ? 0 : 0.24, ease: 'easeOut' }}
          >
            <Outlet />
          </motion.main>
        </AnimatePresence>
        {pageFooter}
      </div>
    </div>
  )
}
