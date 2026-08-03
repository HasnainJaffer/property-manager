'use client'

import { useState, useEffect } from 'react'
import { IconSun, IconMoon, IconMenu2, IconPlus } from '@tabler/icons-react'

interface TopbarAction {
  label: string
  onClick?: () => void
}

interface TopbarProps {
  title: string
  subtitle: React.ReactNode
  action?: TopbarAction
  onMenuOpen?: () => void
  hideActionOnMobile?: boolean
}

export default function Topbar({ title, subtitle, action, onMenuOpen, hideActionOnMobile }: TopbarProps) {
  const [isDark, setIsDark] = useState(true)

  useEffect(() => {
    const saved = localStorage.getItem('theme')
    const theme = saved ?? document.documentElement.getAttribute('data-theme') ?? 'dark'
    setIsDark(theme !== 'light')
    document.documentElement.setAttribute('data-theme', theme === 'light' ? 'light' : 'dark')
  }, [])

  function toggleTheme() {
    const next = isDark ? 'light' : 'dark'
    document.documentElement.setAttribute('data-theme', next)
    localStorage.setItem('theme', next)
    setIsDark(!isDark)
  }

  const iconBtnStyle: React.CSSProperties = {
    width: 34, height: 34, borderRadius: 8, flexShrink: 0,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'var(--surface)', border: '1px solid var(--border)',
    color: 'var(--text-dim)', cursor: 'pointer',
    transition: 'color .15s, border-color .15s',
  }

  return (
    <div style={{
      position: 'sticky',
      top: 0,
      zIndex: 10,
      padding: '14px 20px 16px',
      background: 'linear-gradient(180deg, var(--bg) 62%, transparent)',
    }}
    className="md:px-7 md:pt-5 md:pb-6"
    >

      {/* ── Row 1: hamburger + title + right buttons ──────────────────── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>

        {/* Left: hamburger (mobile only) + title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>

          {/* Hamburger — mobile only */}
          <button
            type="button"
            onClick={onMenuOpen}
            aria-label="Open menu"
            className="flex md:hidden"
            style={{ ...iconBtnStyle, display: undefined, flexShrink: 0 }}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--text)'; e.currentTarget.style.borderColor = 'var(--border-2)' }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-dim)'; e.currentTarget.style.borderColor = 'var(--border)' }}
          >
            <IconMenu2 size={16} strokeWidth={1.75} />
          </button>

          <h1 style={{
            fontSize: 19, fontWeight: 600, color: 'var(--text)', lineHeight: 1.2, margin: 0,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {title}
          </h1>
        </div>

        {/* Right: search (desktop) + theme + bell + action */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>

          {/* Theme toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            style={iconBtnStyle}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--text)'; e.currentTarget.style.borderColor = 'var(--border-2)' }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-dim)'; e.currentTarget.style.borderColor = 'var(--border)' }}
          >
            {isDark ? <IconSun size={15} strokeWidth={1.75} /> : <IconMoon size={15} strokeWidth={1.75} />}
          </button>

          {/* Primary action — "+" on mobile, full label on desktop */}
          {action && (
            <button
              type="button"
              onClick={action.onClick}
              style={{
                alignItems: 'center', justifyContent: 'center', gap: 6,
                height: 34, borderRadius: 8,
                background: 'linear-gradient(180deg, var(--indigo), var(--indigo-2))',
                boxShadow: '0 4px 16px var(--glow-i)',
                color: '#fff', fontSize: 13, fontWeight: 500,
                border: 'none', cursor: 'pointer', flexShrink: 0,
                transition: 'opacity .15s',
              }}
              className={hideActionOnMobile ? 'hidden md:flex md:px-[14px]' : 'flex w-[34px] md:w-auto md:px-[14px]'}
              onMouseEnter={e => (e.currentTarget.style.opacity = '0.88')}
              onMouseLeave={e => (e.currentTarget.style.opacity = '1')}
            >
              {/* Mobile: plus icon */}
              <IconPlus size={16} strokeWidth={2.2} className="flex md:hidden" />
              {/* Desktop: full label */}
              <span className="hidden md:inline">{action.label}</span>
            </button>
          )}
        </div>
      </div>

      {/* ── Row 2: subtitle ───────────────────────────────────────────── */}
      <p style={{
        fontSize: 13, color: 'var(--text-dim)', lineHeight: 1.4,
        margin: '5px 0 0',
      }}>
        {subtitle}
      </p>

    </div>
  )
}
