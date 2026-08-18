'use client'

import { useState, useEffect } from 'react'
import { usePathname, useParams } from 'next/navigation'
import Topbar from './Topbar'
import Sidebar from './Sidebar'
import MobileDrawer from './MobileDrawer'
import { useOrgData } from '@/lib/org-data-context'
import { syncStoredTheme } from '@/lib/theme'

interface AppShellAction {
  label: string
  onClick?: () => void
}

interface AppShellProps {
  children: React.ReactNode
  title: string
  subtitle: React.ReactNode
  action?: AppShellAction
  hideActionOnMobile?: boolean
}

export default function AppShell({ children, title, subtitle, action, hideActionOnMobile }: AppShellProps) {
  const { orgSlug, orgName, orgTypeLabel, currentUser, charges, certs } = useOrgData()
  const pathname = usePathname()
  const params   = useParams()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  // The theme toggle lives in Settings, but every page needs the saved
  // preference re-applied on load since only Settings renders the control.
  useEffect(() => {
    syncStoredTheme()
  }, [])

  const slug         = (typeof params?.orgSlug === 'string' ? params.orgSlug : '') || orgSlug
  const segments     = pathname.split('/').filter(Boolean)
  // First segment after orgSlug, not the last — so a sub-route like
  // properties/[propertyId] still keeps "Properties" highlighted in the sidebar.
  const currentPage  = segments[1] ?? 'dashboard'

  const firstName    = currentUser?.firstName ?? ''
  const lastName     = currentUser?.lastName  ?? ''
  const userName     = [firstName, lastName].filter(Boolean).join(' ')
  const userInitials = firstName && lastName
    ? `${firstName[0]}${lastName[0]}`.toUpperCase()
    : firstName ? firstName[0].toUpperCase() : '…'

  const sidebarProps = {
    currentPage,
    orgSlug:       slug,
    role:          currentUser?.role ?? 'owner',
    userName,
    userInitials,
    userRoleLabel: currentUser?.roleLabel ?? '',
    orgName:       orgName  || '—',
    orgTypeLabel:  orgTypeLabel || '—',
    badges: {
      rent:       charges.filter(c => c.status === 'overdue').length,
      compliance: certs.filter(c => c.status === 'expired' || c.status === 'expiring_soon').length,
    },
  }

  return (
    <div style={{ position: 'relative', height: '100%', overflow: 'hidden', background: 'var(--bg)' }}>

      <MobileDrawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        {...sidebarProps}
      />

      {/* Ambient gradient blobs — desktop only (filter: blur is too expensive on mobile GPU) */}
      <div
        aria-hidden
        className="hidden md:block"
        style={{
          position: 'absolute', top: -180, left: -120,
          width: 520, height: 520, borderRadius: '50%',
          background: 'radial-gradient(closest-side, var(--bg-grad-1), transparent 70%)',
          filter: 'blur(80px)', opacity: 0.8,
          pointerEvents: 'none', zIndex: 0,
        }}
      />
      <div
        aria-hidden
        className="hidden md:block"
        style={{
          position: 'absolute', bottom: -200, right: -160,
          width: 620, height: 620, borderRadius: '50%',
          background: 'radial-gradient(closest-side, var(--bg-grad-2), transparent 70%)',
          filter: 'blur(80px)', opacity: 0.8,
          pointerEvents: 'none', zIndex: 0,
        }}
      />

      {/* Two-column shell */}
      <div style={{ position: 'relative', zIndex: 1, display: 'flex', height: '100%', overflow: 'hidden' }}>

        {/* Desktop sidebar */}
        <div className="hidden md:flex">
          <Sidebar {...sidebarProps} />
        </div>

        {/* Main panel */}
        <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
          <main
            style={{ height: '100%', overflowY: 'auto', overflowX: 'hidden' }}
            className="crystal-scroll"
          >
            <Topbar
              title={title}
              subtitle={subtitle}
              action={action}
              hideActionOnMobile={hideActionOnMobile}
              onMenuOpen={() => setMobileMenuOpen(true)}
            />
            <div style={{ padding: '0 16px 48px' }} className="md:px-7">
              {children}
            </div>
          </main>
        </div>
      </div>
    </div>
  )
}
