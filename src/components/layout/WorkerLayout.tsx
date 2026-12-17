import { motion } from 'framer-motion'
import { ClipboardList, UserRound } from 'lucide-react'
import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import { SignOutButton } from '../auth/SignOutButton.tsx'
import { NotificationBell } from '../common/NotificationBell.tsx'
import { PortalDrawerShell } from '../common/PortalDrawerShell.tsx'
import { WorkspaceControls } from '../common/WorkspaceControls.tsx'
import { useAuth } from '../../context/useAuth.ts'
import { StatusBadge } from '../ui/StatusBadge.tsx'

const navigation = [
  { to: '/worker/dashboard', label: 'My tasks & GPS', icon: ClipboardList },
  { to: '/worker/profile', label: 'My profile', icon: UserRound },
]

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Worker navigation" className="grid gap-1">
      <p className="text-muted px-3 pt-5 pb-2 text-[0.62rem] font-bold tracking-[0.18em] uppercase">
        Worker workspace
      </p>
      {navigation.map(({ to, label, icon: Icon }) => (
        <NavLink
          end
          key={to}
          onClick={onNavigate}
          to={to}
          className={({ isActive }) =>
            `group relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition duration-200 ${
              isActive
                ? 'bg-neon/10 text-neon'
                : 'text-mist hover:bg-panel-soft hover:text-ink'
            }`
          }
        >
          {({ isActive }) => (
            <>
              {isActive && (
                <motion.span
                  aria-hidden="true"
                  className="bg-neon absolute inset-y-2 left-0 w-0.5 rounded-full"
                  layoutId="worker-navigation-indicator"
                />
              )}
              <Icon
                aria-hidden="true"
                className={isActive ? 'text-neon' : 'text-muted'}
                size={17}
              />
              {label}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

export function WorkerLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const { session } = useAuth()

  return (
    <PortalDrawerShell
      brandSubtitle="Field operations"
      brandTo="/worker/dashboard"
      closeLabel="Close worker navigation"
      drawerId="worker-mobile-navigation"
      headerActions={
        <>
          <WorkspaceControls />
          {session && <NotificationBell userId={session.user.id} />}
          <SignOutButton />
          <StatusBadge dot tone="success">
            <span className="hidden sm:inline">Worker access</span>
            <span className="sm:hidden">Worker</span>
          </StatusBadge>
        </>
      }
      headerBreadcrumb={
        <p className="text-muted hidden text-[0.68rem] font-medium tracking-[0.16em] uppercase lg:block">
          Public waste management <span className="text-line-bright mx-2">/</span> Field
          operations
        </p>
      }
      mobileOpen={mobileOpen}
      onCloseMobile={() => setMobileOpen(false)}
      onOpenMobile={() => setMobileOpen(true)}
      openLabel="Open worker navigation"
      pageFooter={
        <footer className="border-line text-muted mt-12 border-t pt-5 text-[0.68rem]">
          Worker access is restricted by role, ward assignment, task ownership, and
          Supabase RLS.
        </footer>
      }
      renderNavigation={(onNavigate) => <Navigation onNavigate={onNavigate} />}
      sidebarFooter={
        <div className="border-line bg-abyss rounded-2xl border p-4">
          <p className="text-ink text-xs font-semibold">Authorized field access</p>
          <p className="text-muted mt-2 text-xs leading-5">
            Only your assigned tasks appear here. Live GPS sharing runs strictly when you
            grant consent.
          </p>
        </div>
      }
    />
  )
}
