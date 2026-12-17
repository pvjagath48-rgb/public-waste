import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowUpRight, Menu, Sprout, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { SignOutButton } from '../auth/SignOutButton.tsx'
import { BrandMark } from '../common/BrandMark.tsx'
import { WorkspaceControls } from '../common/WorkspaceControls.tsx'
import { useLanguage } from '../../context/languageContext.ts'
import { useAuth } from '../../context/useAuth.ts'
import { useMobileDrawer } from '../../hooks/useMobileDrawer.ts'
import { getDashboardPath } from '../../services/authService.ts'
import { ButtonLink } from '../ui/ButtonLink.tsx'

function PublicNavigation() {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const reduceMotion = useReducedMotion()
  const { pathname } = useLocation()
  const { session, profile } = useAuth()
  const { t } = useLanguage()

  const pageLinks = [
    { href: '#home', label: t('navHome') },
    { href: '#portals', label: t('navPortals') },
    { href: '#services', label: t('navServices') },
    { href: '#how-it-works', label: t('navWorkflow') },
    { href: '#impact', label: t('navImpact') },
  ]

  function closeMenu() {
    setMenuOpen(false)
  }

  useMobileDrawer({
    isOpen: menuOpen,
    onClose: closeMenu,
    drawerId: 'mobile-public-navigation',
    triggerRef: menuButtonRef,
    trapFocus: false,
    lockScroll: false,
  })

  return (
    <header className="border-line/80 bg-panel/90 sticky top-0 z-50 border-b backdrop-blur-xl">
      <div className="mx-auto flex min-h-[4.75rem] max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-7 lg:px-10">
        <BrandMark compact useTranslatedName />

        <nav aria-label="Main navigation" className="hidden items-center gap-1 xl:flex">
          {pageLinks.map(({ href, label }) => (
            <a
              className="text-mist hover:bg-panel-soft hover:text-ink rounded-lg px-2.5 py-2 text-[0.8rem] font-medium transition"
              href={pathname === '/' ? href : `/${href}`}
              key={href}
            >
              {label}
            </a>
          ))}
        </nav>

        <div className="ml-auto hidden items-center gap-2 xl:flex">
          <WorkspaceControls />
          {session ? (
            <>
              <ButtonLink
                className="px-3"
                size="sm"
                to={profile ? getDashboardPath(profile.role) : '/login'}
                variant="ghost"
              >
                {t('navDashboard')}
              </ButtonLink>
              <SignOutButton />
            </>
          ) : (
            <>
              <ButtonLink className="px-3" size="sm" to="/login/citizen" variant="ghost">
                {t('navLogin')}
              </ButtonLink>
              <ButtonLink
                size="sm"
                to="/register"
                trailingIcon={<ArrowUpRight aria-hidden="true" size={14} />}
              >
                {t('navRegister')}
              </ButtonLink>
            </>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2 xl:hidden">
          <WorkspaceControls />
          <ButtonLink
            className="min-h-9 px-3"
            onClick={closeMenu}
            size="sm"
            to={
              session
                ? profile
                  ? getDashboardPath(profile.role)
                  : '/login'
                : '/login/citizen'
            }
          >
            {session ? t('navDashboard') : t('navLogin')}
          </ButtonLink>
          <button
            aria-controls="mobile-public-navigation"
            aria-expanded={menuOpen}
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="border-line bg-panel text-mist hover:border-line-bright hover:text-ink flex size-10 items-center justify-center rounded-xl border transition"
            onClick={() => setMenuOpen((isOpen) => !isOpen)}
            ref={menuButtonRef}
            type="button"
          >
            {menuOpen ? (
              <X aria-hidden="true" size={18} />
            ) : (
              <Menu aria-hidden="true" size={18} />
            )}
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {menuOpen && (
          <motion.div
            animate={{ opacity: 1, height: 'auto' }}
            className="border-line bg-abyss overflow-hidden border-t xl:hidden"
            exit={{ opacity: 0, height: 0 }}
            initial={{ opacity: 0, height: 0 }}
            id="mobile-public-navigation"
            transition={{ duration: reduceMotion ? 0 : 0.2, ease: 'easeOut' }}
          >
            <nav
              aria-label="Mobile navigation"
              className="mx-auto grid max-w-3xl gap-1 px-4 py-4"
            >
              {pageLinks.map(({ href, label }) => (
                <a
                  className="text-mist hover:bg-panel-soft hover:text-ink min-h-11 rounded-lg px-3 py-3 text-sm font-medium transition"
                  href={pathname === '/' ? href : `/${href}`}
                  key={href}
                  onClick={closeMenu}
                >
                  {label}
                </a>
              ))}
              <Link
                className="text-mist hover:bg-panel-soft hover:text-ink min-h-11 rounded-lg px-3 py-3 text-sm font-medium transition"
                onClick={closeMenu}
                to="/login/admin"
              >
                {t('adminPortal')}
              </Link>
              <Link
                className="text-mist hover:bg-panel-soft hover:text-ink min-h-11 rounded-lg px-3 py-3 text-sm font-medium transition"
                onClick={closeMenu}
                to="/login/worker"
              >
                {t('workerPortal')}
              </Link>
              {session ? (
                <SignOutButton onSignedOut={closeMenu} />
              ) : (
                <Link
                  className="text-neon min-h-11 rounded-lg px-3 py-3 text-sm font-semibold transition"
                  onClick={closeMenu}
                  to="/register"
                >
                  {t('navRegister')}
                </Link>
              )}
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  )
}

function PublicFooter() {
  const { pathname } = useLocation()
  const { t } = useLanguage()

  return (
    <footer className="border-line bg-panel border-t">
      <div className="mx-auto max-w-[1440px] px-4 py-10 sm:px-7 sm:py-12 lg:px-10">
        <div className="grid gap-10 md:grid-cols-[1.2fr_0.8fr]">
          <div className="max-w-md">
            <BrandMark compact useTranslatedName />
            <p className="text-mist mt-4 text-sm leading-6">
              Smart ward-wise municipal waste management platform with real GPS reporting,
              worker consent tracking, QR bin reporting, and role-isolated workflows.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            <div>
              <h2 className="text-ink text-xs font-semibold tracking-[0.14em] uppercase">
                Portals
              </h2>
              <div className="mt-4 grid gap-3">
                <Link
                  className="text-muted hover:text-neon w-fit text-sm transition"
                  to="/login/admin"
                >
                  {t('adminPortal')}
                </Link>
                <Link
                  className="text-muted hover:text-neon w-fit text-sm transition"
                  to="/login/citizen"
                >
                  {t('citizenPortal')}
                </Link>
                <Link
                  className="text-muted hover:text-neon w-fit text-sm transition"
                  to="/login/worker"
                >
                  {t('workerPortal')}
                </Link>
              </div>
            </div>
            <div>
              <h2 className="text-ink text-xs font-semibold tracking-[0.14em] uppercase">
                Community
              </h2>
              <div className="mt-4 grid gap-3">
                <Link
                  className="text-muted hover:text-neon w-fit text-sm transition"
                  to="/report"
                >
                  {t('reportWaste')}
                </Link>
                <Link
                  className="text-muted hover:text-neon w-fit text-sm transition"
                  to="/register"
                >
                  {t('navRegister')}
                </Link>
                <a
                  className="text-muted hover:text-neon w-fit text-sm transition"
                  href={pathname === '/' ? '#how-it-works' : '/#how-it-works'}
                >
                  {t('navWorkflow')}
                </a>
              </div>
            </div>
            <div>
              <h2 className="text-ink text-xs font-semibold tracking-[0.14em] uppercase">
                Platform
              </h2>
              <div className="mt-4 grid gap-3">
                <Link
                  className="text-muted hover:text-neon w-fit text-sm transition"
                  to="/privacy"
                >
                  Privacy
                </Link>
                <Link
                  className="text-muted hover:text-neon w-fit text-sm transition"
                  to="/terms"
                >
                  Terms
                </Link>
                <a
                  className="text-muted hover:text-neon w-fit text-sm transition"
                  href={pathname === '/' ? '#faq' : '/#faq'}
                >
                  Architecture FAQ
                </a>
              </div>
            </div>
          </div>
        </div>

        <div className="border-line text-muted mt-10 flex flex-col gap-3 border-t pt-5 text-xs sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} CleanCity Municipal Waste Management System.</p>
          <p className="inline-flex items-center gap-1.5">
            <Sprout aria-hidden="true" className="text-neon" size={14} />
            Ward-wise · GPS-enabled · RLS secured
          </p>
        </div>
      </div>
    </footer>
  )
}

export function PublicSiteLayout() {
  return (
    <div className="bg-void text-ink min-h-screen">
      <PublicNavigation />
      <Outlet />
      <PublicFooter />
    </div>
  )
}
