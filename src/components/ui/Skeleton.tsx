'use client'

import React from 'react'

/* ────────────────────────────────────────────────────────────────────────────
   Skeleton — Crystal loading placeholder
   Grey shimmer box (see .crystal-skeleton in globals.css). Pages render their
   real chrome immediately and drop these in exactly where data will appear,
   sized to the same line boxes so nothing shifts when the data loads.
   ──────────────────────────────────────────────────────────────────────────── */

interface SkeletonProps {
  width?: number | string
  height?: number | string
  radius?: number
  style?: React.CSSProperties
}

export default function Skeleton({ width = '100%', height = 12, radius = 6, style }: SkeletonProps) {
  // span (not div) so it can sit inside <p> text slots without invalid DOM nesting
  return <span aria-hidden className="crystal-skeleton" style={{ display: 'block', width, height, borderRadius: radius, ...style }} />
}
