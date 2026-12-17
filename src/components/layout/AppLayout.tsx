import { motion } from 'framer-motion'
import {
  ArrowUpRight,
  Command,
  LayoutDashboard,
  Palette,
  QrCode,
  ShieldCheck,
} from 'lucide-react'
import { useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { SignOutButton } from '../auth/SignOutButton.tsx'
import { NotificationBell } from '../common/NotificationBell.tsx'
import { PortalDrawerShell } from '../common/PortalDrawerShell.tsx'
import { WorkspaceControls } from '../common/WorkspaceControls.tsx'
import { useAuth } from '../../context/useAuth.ts'
import { isSuperAdminRole } from '../../types/waste.ts'
import { StatusBadge } from '../ui/StatusBadge.tsx'

const navigation = [
  { to: '/admin/dashboard', label: 'Operations console', icon: ShieldCheck, end: false },
  { to: '/report', label: 'QR bin entry', icon: QrCode, end: false },
  { to: '/system', label: 'Design system', icon: Palette, end: false },
  { to: '/', label: 'Public portal', icon: LayoutDashboard, end: true },
]

function NavigationLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main navigation" className="grid gap-1">
      <p className="text-muted px-3 pt-5 pb-2 text-[0.62rem] font-bold tracking-[0.18em] uppercase">
        Workspace
      </p>
      {navigation.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          end={end}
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
                  layoutId="active-navigation-indicator"
                />
              )}
              <Icon
                aria-hidden="true"
                className={isActive ? 'text-neon' : 'text-muted group-hover:text-mist'}
                size={17}
                strokeWidth={1.8}
              />
              {label}
              {to === '/system' && (
                <span className="border-line-bright text-muted ml-auto rounded-md border px-1.5 py-0.5 text-[0.58rem] tracking-wide">
                  UI
                </span>
              )}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

export function AppLayout() {
  const [mobileMenuRoute, setMobileMenuRoute] = useState<string | null>(null)
  const location = useLocation()
  const { session, profile } = useAuth()
  const mobileMenuOpen = mobileMenuRoute === location.pathname
  const roleLabel = profile
    ? isSuperAdminRole(profile.role)
      ? 'Super Admin'
      : profile.role === 'ward_admin'
        ? 'Ward Admin'
        : profile.role
    : 'Role protected'

  return (
    <PortalDrawerShell
      brandSubtitle="Municipal ops"
      brandTo="/admin/dashboard"
      drawerId="mobile-navigation"
      headerActions={
        <>
          <WorkspaceControls />
          {session && <NotificationBell userId={session.user.id} />}
          {session && <SignOutButton />}
          <StatusBadge dot tone="success">
            <span className="hidden sm:inline">{roleLabel}</span>
            <span className="sm:hidden">Active</span>
          </StatusBadge>
          <Link
            aria-label="Open design system"
            className="border-line text-mist hover:border-neon/30 hover:text-neon hidden size-9 items-center justify-center rounded-xl border transition sm:flex"
            to="/system"
          >
            <ArrowUpRight aria-hidden="true" size={16} />
          </Link>
        </>
      }
      headerBreadcrumb={
        <p className="text-muted hidden text-[0.68rem] font-medium tracking-[0.16em] uppercase lg:block">
          Public waste management <span className="text-line-bright mx-2">/</span>{' '}
          {roleLabel}
        </p>
      }
      mobileFooter={
        <p className="border-line text-muted mt-auto border-t pt-4 text-xs leading-5">
          Access is restricted by role and ward-level database authorization.
        </p>
      }
      mobileOpen={mobileMenuOpen}
      onCloseMobile={() => setMobileMenuRoute(null)}
      onOpenMobile={() => setMobileMenuRoute(location.pathname)}
      pageFooter={
        <footer className="border-line text-muted mt-12 flex flex-col gap-2 border-t pt-5 text-[0.68rem] sm:flex-row sm:items-center sm:justify-between">
          <p>© CleanCity · Municipal Public Waste Management Platform</p>
          <p>Ward isolation and role permissions are enforced by Supabase RLS.</p>
        </footer>
      }
      renderNavigation={(onNavigate) => <NavigationLinks onNavigate={onNavigate} />}
      sidebarFooter={
        <>
          <div className="border-line bg-abyss rounded-2xl border p-4">
            <div className="flex items-center gap-2">
              <Command aria-hidden="true" className="text-neon" size={15} />
              <span className="text-ink text-xs font-semibold">{roleLabel}</span>
            </div>
            <p className="text-muted mt-2 text-xs leading-5">
              Management actions and ward isolation are enforced by Supabase RLS policies.
            </p>
          </div>
          <p className="text-muted mt-5 px-1 text-[0.65rem]">
            CLEAN CITY / MUNICIPAL PLATFORM
          </p>
        </>
      }
    />
  )
}
