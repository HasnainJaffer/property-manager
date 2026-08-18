export type Theme = 'light' | 'dark'

export function getStoredTheme(): Theme {
  if (typeof window === 'undefined') return 'dark'
  return localStorage.getItem('theme') === 'light' ? 'light' : 'dark'
}

// Applies a theme to the document and persists it — call this on toggle.
export function setStoredTheme(theme: Theme) {
  document.documentElement.setAttribute('data-theme', theme)
  localStorage.setItem('theme', theme)
}

// Re-applies whatever theme is already stored — call this on mount of any
// page so the saved preference sticks on pages that don't render the toggle.
export function syncStoredTheme() {
  document.documentElement.setAttribute('data-theme', getStoredTheme())
}
