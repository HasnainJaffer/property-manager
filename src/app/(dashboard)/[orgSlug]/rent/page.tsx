'use client'

import { useState, useEffect, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { IconChevronLeft, IconChevronRight, IconX, IconPlus } from '@tabler/icons-react'
import AppShell from '@/components/layout/AppShell'
import PageWrapper from '@/components/layout/PageWrapper'
import { createClient } from '@/lib/supabase/client'
import { friendlyError } from '@/lib/format-error'
import { useOrgData, type ChargeRow, type PaymentRow } from '@/lib/org-data-context'
import CrystalSelect from '@/components/ui/CrystalSelect'
import CrystalDatePicker from '@/components/ui/CrystalDatePicker'
import Skeleton from '@/components/ui/Skeleton'

const PAYMENT_METHOD_OPTIONS = [
  { value: 'bank_transfer',  label: 'Bank Transfer' },
  { value: 'standing_order', label: 'Standing Order' },
  { value: 'direct_debit',   label: 'Direct Debit' },
  { value: 'cash',           label: 'Cash' },
  { value: 'cheque',         label: 'Cheque' },
  { value: 'card',           label: 'Card' },
  { value: 'other',          label: 'Other' },
]

const CHARGE_TYPE_OPTIONS = [
  { value: 'rent',           label: 'Rent' },
  { value: 'deposit',        label: 'Deposit' },
  { value: 'deposit_return', label: 'Deposit Return' },
  { value: 'maintenance',    label: 'Maintenance' },
  { value: 'utilities',      label: 'Utilities' },
  { value: 'insurance',      label: 'Insurance' },
  { value: 'management_fee', label: 'Management Fee' },
  { value: 'legal',          label: 'Legal' },
  { value: 'other',          label: 'Other' },
]

// ─── Types ────────────────────────────────────────────────────────────────────

interface MonthSummary {
  year:      number
  month:     number
  totalDue:  number
  collected: number
  shortLabel: string
}

interface ActiveTenancy {
  id: string; lead_name: string; property_unit: string
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtGBP(n: number) {
  return `£${n.toLocaleString('en-GB', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}

function fmtDate(d: string) {
  const [y, m, day] = d.split('-')
  return `${day}/${m}/${y}`
}

function monthLabel(year: number, month: number): string {
  return new Date(year, month - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' })
}

function leadTenantName(charge: ChargeRow): string {
  if (!charge.tenancies) return '—'
  const lead = charge.tenancies.tenancy_tenants.find(t => t.is_lead) ?? charge.tenancies.tenancy_tenants[0]
  return lead?.tenants ? `${lead.tenants.first_name} ${lead.tenants.last_name}` : '—'
}

function propertyUnit(charge: ChargeRow): string {
  if (!charge.tenancies?.units) return '—'
  const { unit_ref, properties } = charge.tenancies.units
  return properties ? `${properties.name} · ${unit_ref}` : unit_ref
}

interface OutstandingCharge {
  id: string
  amount: number
  paid_amount: number
  due_date: string
  created_at: string
  charge_type: string
  description: string | null
}

interface Allocation {
  charge: OutstandingCharge
  allocate: number
  resultingBalance: number
}

// Oldest-first allocation: due_date, then created_at as tiebreaker so same-day
// charges settle in the order they were added rather than in undefined DB order.
function computeAllocations(charges: OutstandingCharge[], paymentAmount: number): { allocations: Allocation[]; unallocated: number } {
  let remaining = paymentAmount
  const allocations: Allocation[] = []

  for (const charge of charges) {
    if (remaining <= 0) break
    const balance = charge.amount - charge.paid_amount
    if (balance <= 0) continue
    const allocate = Math.min(remaining, balance)
    allocations.push({ charge, allocate, resultingBalance: balance - allocate })
    remaining -= allocate
  }

  return { allocations, unallocated: Math.max(remaining, 0) }
}

function chargeTypeLabel(type: string): string {
  return CHARGE_TYPE_OPTIONS.find(o => o.value === type)?.label ?? type
}

function paymentMethodLabel(method: string): string {
  return PAYMENT_METHOD_OPTIONS.find(o => o.value === method)?.label ?? method
}

function buildMonthSummaries(rows: { due_date: string; amount: number; paid_amount: number }[]): MonthSummary[] {
  const now = new Date()
  const map = new Map<string, MonthSummary>()

  for (let i = 11; i >= 0; i--) {
    const d   = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    map.set(key, {
      year:       d.getFullYear(),
      month:      d.getMonth() + 1,
      totalDue:   0,
      collected:  0,
      shortLabel: d.toLocaleString('en-GB', { month: 'short' }),
    })
  }

  for (const row of rows) {
    const key     = row.due_date.slice(0, 7)
    const summary = map.get(key)
    if (summary) {
      summary.totalDue  += row.amount
      summary.collected += row.paid_amount
    }
  }

  return Array.from(map.values())
}

// ─── Animations ───────────────────────────────────────────────────────────────

const pageVariants = { hidden: { opacity: 0, y: 4 }, visible: { opacity: 1, y: 0, transition: { duration: 0.18, ease: 'easeOut' as const } } }
const stagger = { visible: { transition: { staggerChildren: 0.04 } } }
const rowAnim = { hidden: { opacity: 0, y: 3 }, visible: { opacity: 1, y: 0, transition: { duration: 0.15 } } }

// ─── Status badge ─────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  if (status === 'paid')      return <span className="crystal-pill healthy"  style={{ fontSize: 10.5 }}>Paid</span>
  if (status === 'partial')   return <span className="crystal-pill warn"     style={{ fontSize: 10.5 }}>Partial</span>
  if (status === 'overdue')   return <span className="crystal-pill arrears"  style={{ fontSize: 10.5 }}>Overdue</span>
  if (status === 'waived')    return <span className="crystal-pill void"     style={{ fontSize: 10.5 }}>Waived</span>
  if (status === 'cancelled') return <span className="crystal-pill void"     style={{ fontSize: 10.5 }}>Cancelled</span>
  return                             <span className="crystal-pill"          style={{ fontSize: 10.5 }}>Pending</span>
}

// ─── Bar chart ────────────────────────────────────────────────────────────────

function RentChart({
  summaries,
  selectedYear,
  selectedMonth,
  onSelect,
}: {
  summaries: MonthSummary[]
  selectedYear: number
  selectedMonth: number
  onSelect: (year: number, month: number, offset: number) => void
}) {
  const [hovered, setHovered] = useState<number | null>(null)

  const maxTotal = Math.max(...summaries.map(s => s.totalDue), 1)
  const BAR_H    = 72 // px

  return (
    <div style={{
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderRadius: 14,
      backdropFilter: 'blur(18px)',
      WebkitBackdropFilter: 'blur(18px)',
      boxShadow: '0 1px 0 rgba(255,255,255,0.06) inset, 0 8px 24px -8px rgba(0,0,0,0.28)',
      padding: '16px 20px 14px',
      marginBottom: 16,
    }}>
      <p style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-mute)', marginBottom: 14 }}>
        12-Month Overview
      </p>

      <div style={{ display: 'flex', gap: 4, alignItems: 'flex-end', height: BAR_H + 28 }}>
        {summaries.map((s, i) => {
          const isSelected = s.year === selectedYear && s.month === selectedMonth
          const isHovered  = hovered === i
          const dueH  = s.totalDue  > 0 ? Math.max((s.totalDue  / maxTotal) * BAR_H, 4) : 2
          const collH = s.totalDue  > 0 ? (s.collected / s.totalDue) * dueH             : 0
          const offset = i - 11

          return (
            <div
              key={i}
              onClick={() => onSelect(s.year, s.month, offset)}
              onMouseEnter={() => setHovered(i)}
              onMouseLeave={() => setHovered(null)}
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                position: 'relative',
              }}
            >
              {/* Tooltip */}
              <AnimatePresence>
                {isHovered && s.totalDue > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.12 }}
                    style={{
                      position: 'absolute',
                      bottom: BAR_H + 14,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: 'var(--surface-3)',
                      border: '1px solid var(--border-2)',
                      borderRadius: 8,
                      padding: '7px 10px',
                      whiteSpace: 'nowrap',
                      zIndex: 10,
                      boxShadow: '0 4px 16px rgba(0,0,0,0.3)',
                      pointerEvents: 'none',
                    }}
                  >
                    <p style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>
                      {monthLabel(s.year, s.month)}
                    </p>
                    <p style={{ fontSize: 10, color: 'var(--text-dim)', marginBottom: 2 }}>
                      Due&nbsp;&nbsp;&nbsp;&nbsp;{fmtGBP(s.totalDue)}
                    </p>
                    <p style={{ fontSize: 10, color: 'var(--mint)', marginBottom: 2 }}>
                      Paid&nbsp;&nbsp;&nbsp;&nbsp;{fmtGBP(s.collected)}
                    </p>
                    {s.totalDue - s.collected > 0 && (
                      <p style={{ fontSize: 10, color: 'var(--rose)' }}>
                        Owed&nbsp;&nbsp;&nbsp;{fmtGBP(s.totalDue - s.collected)}
                      </p>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Bar area */}
              <div style={{
                width: '100%',
                height: BAR_H,
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
              }}>
                {/* Due bar (background) + collected overlay */}
                <div style={{
                  width: '100%',
                  height: dueH,
                  background: isSelected ? 'var(--surface-3)' : isHovered ? 'var(--surface-3)' : 'var(--surface-2)',
                  borderRadius: '4px 4px 0 0',
                  position: 'relative',
                  overflow: 'hidden',
                  border: isSelected ? '1px solid var(--indigo)' : '1px solid transparent',
                  boxSizing: 'border-box',
                  transition: 'background .15s, border-color .15s',
                }}>
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: collH }}
                    transition={{ duration: 0.6, delay: i * 0.03, ease: 'easeOut' }}
                    style={{
                      position: 'absolute',
                      bottom: 0,
                      left: 0,
                      right: 0,
                      background: 'linear-gradient(180deg, var(--mint), var(--cyan))',
                      borderRadius: '3px 3px 0 0',
                    }}
                  />
                </div>
              </div>

              {/* Month label */}
              <span style={{
                fontSize: 9.5,
                color: isSelected ? 'var(--indigo)' : 'var(--text-mute)',
                fontWeight: isSelected ? 600 : 400,
                letterSpacing: '0.02em',
                userSelect: 'none',
                transition: 'color .15s',
              }}>
                {s.shortLabel}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── KPI card ─────────────────────────────────────────────────────────────────

function KpiCard({ label, value, sub, color, loading }: {
  label: string; value: string; sub?: string; color?: string; loading?: boolean
}) {
  return (
    <div style={{
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderRadius: 14,
      backdropFilter: 'blur(18px)',
      WebkitBackdropFilter: 'blur(18px)',
      boxShadow: '0 1px 0 rgba(255,255,255,0.06) inset',
      padding: '16px 20px',
    }}>
      <p style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-mute)', marginBottom: 8 }}>
        {label}
      </p>
      {loading ? (
        <>
          <div style={{ height: 24.2, display: 'flex', alignItems: 'center' }}>
            <Skeleton width={72} height={22} />
          </div>
          <div style={{ height: 16.5, marginTop: 5, display: 'flex', alignItems: 'center' }}>
            <Skeleton width={96} height={11} />
          </div>
        </>
      ) : (
        <>
          <p style={{ fontSize: 22, fontWeight: 600, fontFamily: 'var(--font-mono)', color: color ?? 'var(--text)', lineHeight: 1.1 }}>
            {value}
          </p>
          {sub && <p style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 5 }}>{sub}</p>}
        </>
      )}
    </div>
  )
}

// ─── Add Charge Modal ─────────────────────────────────────────────────────────

function AddChargeModal({ orgId, tenancies, onClose, onAdded }: {
  orgId: string
  tenancies: ActiveTenancy[]
  onClose: () => void
  onAdded: () => void
}) {
  const [form, setForm] = useState({
    tenancy_id:  tenancies[0]?.id ?? '',
    charge_type: 'rent',
    description: '',
    amount:      '',
    due_date:    new Date().toISOString().slice(0, 10),
  })
  const [error, setError]   = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  function set(k: keyof typeof form, v: string) {
    setForm(f => ({ ...f, [k]: v }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.tenancy_id || !form.amount) return
    setSaving(true); setError(null)

    const { error: err } = await createClient().from('charges').insert({
      org_id:      orgId,
      tenancy_id:  form.tenancy_id,
      charge_type: form.charge_type,
      description: form.description.trim() || null,
      amount:      parseFloat(form.amount),
      paid_amount: 0,
      due_date:    form.due_date,
      status:      'pending',
    })

    if (err) { setError(friendlyError(err)); setSaving(false); return }
    onAdded()
  }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <motion.div
        className="crystal-modal-overlay"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.div
        className="crystal-modal crystal-scroll"
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.16 }}
        style={{ position: 'relative', width: '100%', maxWidth: 420, maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '16px 20px', borderBottom: '1px solid var(--border)',
          position: 'sticky', top: 0, background: 'var(--bg)', zIndex: 1,
        }}>
          <h2 style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', margin: 0 }}>Add charge</h2>
          <button
            onClick={onClose}
            style={{
              width: 28, height: 28, borderRadius: 7, border: 'none', background: 'transparent',
              color: 'var(--text-mute)', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'color .15s, background .15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--text)'; e.currentTarget.style.background = 'var(--surface-2)' }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-mute)'; e.currentTarget.style.background = 'transparent' }}
          >
            <IconX size={15} strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <ModalField label="Tenancy" required>
            <CrystalSelect
              value={form.tenancy_id}
              onChange={v => set('tenancy_id', v)}
              options={tenancies.map(t => ({ value: t.id, label: `${t.lead_name} — ${t.property_unit}` }))}
              placeholder="Select tenancy…"
            />
          </ModalField>

          <div className="grid grid-cols-1 md:grid-cols-2" style={{ gap: 10 }}>
            <ModalField label="Type" required>
              <CrystalSelect value={form.charge_type} onChange={v => set('charge_type', v)} options={CHARGE_TYPE_OPTIONS} />
            </ModalField>
            <ModalField label="Due date" required>
              <CrystalDatePicker value={form.due_date} onChange={v => set('due_date', v)} />
            </ModalField>
          </div>

          <ModalField label="Amount" required>
            <div style={{ position: 'relative' }}>
              <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 12, color: 'var(--text-mute)', pointerEvents: 'none' }}>£</span>
              <input
                required type="number" min="0.01" step="0.01"
                className="crystal-input" style={{ paddingLeft: 22 }}
                value={form.amount} onChange={e => set('amount', e.target.value)} placeholder="950.00"
              />
            </div>
          </ModalField>

          <ModalField label="Description">
            <input className="crystal-input" value={form.description} onChange={e => set('description', e.target.value)} placeholder="e.g. June 2026 rent" />
          </ModalField>

          {error && (
            <p style={{ fontSize: 12, padding: '8px 12px', borderRadius: 8, background: 'rgba(251,113,133,0.08)', border: '1px solid rgba(251,113,133,0.25)', color: 'var(--rose)' }}>
              {error}
            </p>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
            <button
              type="button" onClick={onClose}
              style={{ padding: '7px 14px', borderRadius: 8, fontSize: 13, background: 'var(--surface-2)', border: '1px solid var(--border-2)', color: 'var(--text-dim)', cursor: 'pointer', transition: 'color .15s' }}
              onMouseEnter={e => e.currentTarget.style.color = 'var(--text)'}
              onMouseLeave={e => e.currentTarget.style.color = 'var(--text-dim)'}
            >
              Cancel
            </button>
            <button
              type="submit" disabled={saving}
              style={{ padding: '7px 16px', borderRadius: 8, fontSize: 13, fontWeight: 500, background: 'linear-gradient(180deg, var(--indigo), var(--indigo-2))', boxShadow: '0 4px 14px var(--glow-i)', color: '#fff', border: 'none', cursor: 'pointer', opacity: saving ? 0.6 : 1, transition: 'opacity .15s' }}
            >
              {saving ? 'Adding…' : 'Add charge'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  )
}

// ─── Record Payment Modal ─────────────────────────────────────────────────────

function RecordPaymentModal({ orgId, tenancies, onClose, onRecorded }: {
  orgId: string
  tenancies: ActiveTenancy[]
  onClose: () => void
  onRecorded: () => void
}) {
  const [form, setForm] = useState({
    tenancy_id:     tenancies[0]?.id ?? '',
    amount:         '',
    payment_date:   new Date().toISOString().slice(0, 10),
    payment_method: 'bank_transfer',
    reference:      '',
  })
  const [error, setError]   = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const [outstandingCharges, setOutstandingCharges] = useState<OutstandingCharge[]>([])
  const [loadingOutstanding, setLoadingOutstanding] = useState(false)

  function set(k: keyof typeof form, v: string) {
    setForm(f => ({ ...f, [k]: v }))
  }

  // Load the selected tenancy's outstanding charges so the allocation preview
  // below stays in sync with what submitting will actually apply the payment to.
  useEffect(() => {
    if (!form.tenancy_id) return
    let cancelled = false

    const run = async () => {
      setLoadingOutstanding(true)

      const { data } = await createClient()
        .from('charges')
        .select('id, amount, paid_amount, due_date, created_at, charge_type, description')
        .eq('tenancy_id', form.tenancy_id)
        .in('status', ['pending', 'overdue', 'partial'])
        .order('due_date', { ascending: true })
        .order('created_at', { ascending: true })

      if (cancelled) return

      setOutstandingCharges((data as unknown as OutstandingCharge[]) ?? [])
      setLoadingOutstanding(false)
    }

    run()
    return () => { cancelled = true }
  }, [form.tenancy_id])

  const preview = useMemo(
    () => computeAllocations(outstandingCharges, parseFloat(form.amount) || 0),
    [outstandingCharges, form.amount]
  )

  const cannotAllocate = parseFloat(form.amount) > 0 && !loadingOutstanding && preview.unallocated > 0

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.tenancy_id || !form.amount) return
    setSaving(true); setError(null)

    const supabase = createClient()
    const amount   = parseFloat(form.amount)

    // Re-fetch fresh (in case another payment landed on these charges while
    // this modal was open) and validate the whole amount can be allocated
    // before recording anything — a payment with no charge to apply it to
    // would otherwise be recorded but never show up against any balance.
    const { data: outstanding } = await supabase
      .from('charges')
      .select('id, amount, paid_amount, due_date, created_at, charge_type, description')
      .eq('tenancy_id', form.tenancy_id)
      .in('status', ['pending', 'overdue', 'partial'])
      .order('due_date', { ascending: true })
      .order('created_at', { ascending: true })

    const { allocations, unallocated } = computeAllocations((outstanding as unknown as OutstandingCharge[]) ?? [], amount)

    if (unallocated > 0) {
      setError(
        outstanding?.length
          ? `This exceeds the outstanding balance by ${fmtGBP(unallocated)} — reduce the amount to record this payment.`
          : 'This tenancy has no outstanding charges to allocate a payment to.'
      )
      setSaving(false)
      return
    }

    const { data: payment, error: payErr } = await supabase
      .from('payments')
      .insert({
        org_id: orgId, tenancy_id: form.tenancy_id, amount,
        payment_date: form.payment_date, payment_method: form.payment_method,
        reference: form.reference.trim() || null,
      })
      .select('id')
      .single()

    if (payErr || !payment) {
      setError(payErr ? friendlyError(payErr) : 'Failed to record payment. Please try again.')
      setSaving(false); return
    }

    for (const a of allocations) {
      await supabase.from('payment_allocations').insert({
        payment_id: payment.id, charge_id: a.charge.id, amount_allocated: a.allocate,
      })
    }

    onRecorded()
  }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <motion.div
        className="crystal-modal-overlay"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.div
        className="crystal-modal crystal-scroll"
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.16 }}
        style={{ position: 'relative', width: '100%', maxWidth: 420, maxHeight: '90vh', overflowY: 'auto' }}
      >
        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '16px 20px', borderBottom: '1px solid var(--border)',
          position: 'sticky', top: 0, background: 'var(--bg)', zIndex: 1,
        }}>
          <h2 style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', margin: 0 }}>Record payment</h2>
          <button
            onClick={onClose}
            style={{
              width: 28, height: 28, borderRadius: 7, border: 'none', background: 'transparent',
              color: 'var(--text-mute)', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'color .15s, background .15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--text)'; e.currentTarget.style.background = 'var(--surface-2)' }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-mute)'; e.currentTarget.style.background = 'transparent' }}
          >
            <IconX size={15} strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Tenancy */}
          <ModalField label="Tenancy" required>
            <CrystalSelect
              value={form.tenancy_id}
              onChange={v => set('tenancy_id', v)}
              options={tenancies.map(t => ({ value: t.id, label: `${t.lead_name} — ${t.property_unit}` }))}
              placeholder="Select tenancy…"
            />
          </ModalField>

          <div className="grid grid-cols-1 md:grid-cols-2" style={{ gap: 10 }}>
            <ModalField label="Amount" required>
              <div style={{ position: 'relative' }}>
                <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 12, color: 'var(--text-mute)', pointerEvents: 'none' }}>£</span>
                <input
                  required type="number" min="0.01" step="0.01"
                  className="crystal-input" style={{ paddingLeft: 22 }}
                  value={form.amount} onChange={e => set('amount', e.target.value)} placeholder="950.00"
                />
              </div>
            </ModalField>
            <ModalField label="Date" required>
              <CrystalDatePicker
                value={form.payment_date}
                onChange={v => set('payment_date', v)}
              />
            </ModalField>
          </div>

          {form.tenancy_id && parseFloat(form.amount) > 0 && !loadingOutstanding && (
            preview.allocations.length > 0 ? (
              <div style={{
                padding: '10px 12px', borderRadius: 8,
                background: 'var(--surface-2)', border: '1px solid var(--border)',
                display: 'flex', flexDirection: 'column', gap: 6,
              }}>
                <p style={{ fontSize: 10, fontWeight: 500, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-mute)' }}>
                  This payment will apply to
                </p>
                {preview.allocations.map(a => (
                  <div key={a.charge.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12 }}>
                    <span style={{ color: 'var(--text-dim)' }}>
                      {chargeTypeLabel(a.charge.charge_type)} · {fmtDate(a.charge.due_date)}
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text)', whiteSpace: 'nowrap' }}>
                      {fmtGBP(a.allocate)}{a.resultingBalance > 0 ? ` of ${fmtGBP(a.charge.amount - a.charge.paid_amount)}` : ' — Paid'}
                    </span>
                  </div>
                ))}
                {preview.unallocated > 0 && (
                  <p style={{ fontSize: 11, color: 'var(--rose)' }}>
                    Exceeds the outstanding balance by {fmtGBP(preview.unallocated)} — reduce the amount to record this payment.
                  </p>
                )}
              </div>
            ) : (
              <p style={{ fontSize: 11.5, color: 'var(--rose)' }}>
                No outstanding charges for this tenancy — there&apos;s nothing to allocate this payment to.
              </p>
            )
          )}

          <ModalField label="Method">
            <CrystalSelect
              value={form.payment_method}
              onChange={v => set('payment_method', v)}
              options={PAYMENT_METHOD_OPTIONS}
            />
          </ModalField>

          <ModalField label="Reference">
            <input className="crystal-input" value={form.reference} onChange={e => set('reference', e.target.value)} placeholder="e.g. MITCHELL MAY" />
          </ModalField>

          {error && (
            <p style={{ fontSize: 12, padding: '8px 12px', borderRadius: 8, background: 'rgba(251,113,133,0.08)', border: '1px solid rgba(251,113,133,0.25)', color: 'var(--rose)' }}>
              {error}
            </p>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
            <button
              type="button" onClick={onClose}
              style={{ padding: '7px 14px', borderRadius: 8, fontSize: 13, background: 'var(--surface-2)', border: '1px solid var(--border-2)', color: 'var(--text-dim)', cursor: 'pointer', transition: 'color .15s' }}
              onMouseEnter={e => e.currentTarget.style.color = 'var(--text)'}
              onMouseLeave={e => e.currentTarget.style.color = 'var(--text-dim)'}
            >
              Cancel
            </button>
            <button
              type="submit" disabled={saving || cannotAllocate}
              style={{ padding: '7px 16px', borderRadius: 8, fontSize: 13, fontWeight: 500, background: 'linear-gradient(180deg, var(--indigo), var(--indigo-2))', boxShadow: '0 4px 14px var(--glow-i)', color: '#fff', border: 'none', cursor: saving || cannotAllocate ? 'not-allowed' : 'pointer', opacity: saving || cannotAllocate ? 0.6 : 1, transition: 'opacity .15s' }}
            >
              {saving ? 'Recording…' : 'Record payment'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  )
}

// ─── Charge Detail Modal ──────────────────────────────────────────────────────
// Opened by clicking a charge row/card. Shows the full picture for that one
// charge and offers two settlement shortcuts that skip the tenancy-picker in
// RecordPaymentModal, since we already know exactly which charge this is.

function ChargeDetailModal({
  charge,
  orgId,
  payments,
  onClose,
  onUpdated,
}: {
  charge: ChargeRow
  orgId: string
  payments: PaymentRow[]
  onClose: () => void
  onUpdated: () => void
}) {
  const balance   = charge.amount - charge.paid_amount
  const tenancyId = charge.tenancies?.id ?? null
  const canSettle = tenancyId !== null && balance > 0 && charge.status !== 'waived' && charge.status !== 'cancelled'

  const history = payments
    .flatMap(p => p.payment_allocations
      .filter(a => a.charge_id === charge.id)
      .map(a => ({ date: p.payment_date, method: p.payment_method, reference: p.reference, amount: a.amount_allocated })))
    .sort((a, b) => b.date.localeCompare(a.date))

  const [partialAmount, setPartialAmount] = useState('')
  const [savingFull,    setSavingFull]    = useState(false)
  const [savingPartial, setSavingPartial] = useState(false)
  const [error,         setError]         = useState<string | null>(null)

  async function recordPayment(amount: number, notes: string | null): Promise<boolean> {
    if (!tenancyId) return false
    setError(null)
    const supabase = createClient()

    const { data: payment, error: payErr } = await supabase
      .from('payments')
      .insert({
        org_id: orgId, tenancy_id: tenancyId, amount,
        payment_date: new Date().toISOString().slice(0, 10),
        payment_method: 'bank_transfer', notes,
      })
      .select('id')
      .single()

    if (payErr || !payment) {
      setError(payErr ? friendlyError(payErr) : 'Failed to record payment. Please try again.')
      return false
    }

    const { error: allocErr } = await supabase
      .from('payment_allocations')
      .insert({ payment_id: payment.id, charge_id: charge.id, amount_allocated: amount })

    if (allocErr) { setError(friendlyError(allocErr)); return false }
    return true
  }

  async function handleMarkFullyPaid() {
    setSavingFull(true)
    const ok = await recordPayment(balance, 'Marked fully paid (quick action)')
    setSavingFull(false)
    if (ok) onUpdated()
  }

  async function handleAddPartial(e: React.FormEvent) {
    e.preventDefault()
    const amt = parseFloat(partialAmount)
    if (!amt || amt <= 0) { setError('Enter an amount greater than £0.'); return }
    if (amt > balance) { setError(`This exceeds the remaining balance of ${fmtGBP(balance)}.`); return }
    setSavingPartial(true)
    const ok = await recordPayment(amt, null)
    setSavingPartial(false)
    if (ok) onUpdated()
  }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <motion.div
        className="crystal-modal-overlay"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.div
        className="crystal-modal crystal-scroll"
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.16 }}
        style={{ position: 'relative', width: '100%', maxWidth: 440, maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '16px 20px', borderBottom: '1px solid var(--border)',
          position: 'sticky', top: 0, background: 'var(--bg)', zIndex: 1,
        }}>
          <div>
            <h2 style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', margin: 0 }}>
              {chargeTypeLabel(charge.charge_type)}
            </h2>
            <p style={{ fontSize: 11.5, color: 'var(--text-dim)', margin: '2px 0 0' }}>
              {leadTenantName(charge)} · {propertyUnit(charge)}
            </p>
          </div>
          <button
            onClick={onClose}
            style={{
              width: 28, height: 28, borderRadius: 7, border: 'none', background: 'transparent',
              color: 'var(--text-mute)', cursor: 'pointer', flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'color .15s, background .15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--text)'; e.currentTarget.style.background = 'var(--surface-2)' }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-mute)'; e.currentTarget.style.background = 'transparent' }}
          >
            <IconX size={15} strokeWidth={1.75} />
          </button>
        </div>

        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
          {charge.description && (
            <p style={{ fontSize: 12.5, color: 'var(--text-dim)', margin: 0 }}>{charge.description}</p>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <p style={{ fontSize: 10, color: 'var(--text-mute)', marginBottom: 3 }}>Due</p>
              <p style={{ fontSize: 13, fontFamily: 'var(--font-mono)', color: 'var(--text)' }}>{fmtDate(charge.due_date)}</p>
            </div>
            <StatusBadge status={charge.status} />
          </div>

          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8,
            padding: '12px 0', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)',
          }}>
            <div>
              <p style={{ fontSize: 10, color: 'var(--text-mute)', marginBottom: 3 }}>Amount</p>
              <p style={{ fontSize: 15, fontWeight: 600, fontFamily: 'var(--font-mono)', color: 'var(--text)' }}>{fmtGBP(charge.amount)}</p>
            </div>
            <div>
              <p style={{ fontSize: 10, color: 'var(--text-mute)', marginBottom: 3 }}>Paid</p>
              <p style={{ fontSize: 15, fontWeight: 600, fontFamily: 'var(--font-mono)', color: 'var(--mint)' }}>{fmtGBP(charge.paid_amount)}</p>
            </div>
            <div>
              <p style={{ fontSize: 10, color: 'var(--text-mute)', marginBottom: 3 }}>Balance</p>
              <p style={{ fontSize: 15, fontWeight: 600, fontFamily: 'var(--font-mono)', color: balance > 0 ? 'var(--rose)' : 'var(--text-mute)' }}>
                {balance > 0 ? fmtGBP(balance) : '—'}
              </p>
            </div>
          </div>

          {error && (
            <p style={{ fontSize: 12, padding: '8px 12px', borderRadius: 8, background: 'rgba(251,113,133,0.08)', border: '1px solid rgba(251,113,133,0.25)', color: 'var(--rose)', margin: 0 }}>
              {error}
            </p>
          )}

          {canSettle ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                type="button"
                onClick={handleMarkFullyPaid}
                disabled={savingFull || savingPartial}
                style={{
                  width: '100%', padding: '9px 0', borderRadius: 9, border: 'none', cursor: 'pointer',
                  background: 'linear-gradient(180deg, var(--mint), var(--cyan))',
                  color: '#06241c', fontSize: 13, fontWeight: 600,
                  opacity: savingFull || savingPartial ? 0.6 : 1, transition: 'opacity .15s',
                }}
              >
                {savingFull ? 'Marking paid…' : `Mark fully paid — ${fmtGBP(balance)}`}
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
                <span style={{ fontSize: 10, color: 'var(--text-mute)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>or add part payment</span>
                <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
              </div>

              <form onSubmit={handleAddPartial} style={{ display: 'flex', gap: 8 }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 12, color: 'var(--text-mute)', pointerEvents: 'none' }}>£</span>
                  <input
                    type="number" min="0.01" step="0.01" max={balance}
                    value={partialAmount} onChange={e => setPartialAmount(e.target.value)}
                    placeholder={balance.toFixed(2)}
                    className="crystal-input" style={{ paddingLeft: 22 }}
                  />
                </div>
                <button
                  type="submit" disabled={savingFull || savingPartial}
                  style={{
                    padding: '7px 16px', borderRadius: 8, fontSize: 13, fontWeight: 500,
                    background: 'var(--surface-2)', border: '1px solid var(--border-2)', color: 'var(--text)',
                    cursor: 'pointer', opacity: savingFull || savingPartial ? 0.6 : 1, transition: 'opacity .15s',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {savingPartial ? 'Adding…' : 'Add payment'}
                </button>
              </form>
            </div>
          ) : balance <= 0 ? (
            <p style={{ fontSize: 12.5, color: 'var(--mint)', margin: 0 }}>This charge is fully settled.</p>
          ) : (
            <p style={{ fontSize: 12.5, color: 'var(--text-dim)', margin: 0 }}>
              {tenancyId === null ? 'No tenancy linked to this charge — cannot record a payment.' : `This charge is ${charge.status} — no payment can be recorded against it.`}
            </p>
          )}

          {history.length > 0 && (
            <div>
              <p style={{ fontSize: 10, fontWeight: 500, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-mute)', marginBottom: 8 }}>
                Payment history
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {history.map((h, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: 'var(--text-dim)' }}>
                      {fmtDate(h.date)} · {paymentMethodLabel(h.method)}
                      {h.reference && <span style={{ color: 'var(--text-mute)' }}> · {h.reference}</span>}
                    </span>
                    <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text)', whiteSpace: 'nowrap' }}>{fmtGBP(h.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  )
}

function ModalField({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <label style={{ fontSize: 11.5, fontWeight: 500, color: 'var(--text-dim)' }}>
        {label}{required && <span style={{ color: 'var(--rose)', marginLeft: 3 }}>*</span>}
      </label>
      {children}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function RentPage() {
  const { orgId, charges: allCharges, payments, tenancies, loading, refreshCharges, refreshPayments } = useOrgData()

  const now = new Date()
  const [monthOffset,    setMonthOffset]    = useState(0)
  const [showModal,      setShowModal]      = useState(false)
  const [showAddCharge,  setShowAddCharge]  = useState(false)
  const [selectedCharge, setSelectedCharge] = useState<ChargeRow | null>(null)

  // Compute selected year/month from offset
  const targetDate = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1)
  const year  = targetDate.getFullYear()
  const month = targetDate.getMonth() + 1
  const firstDay = `${year}-${String(month).padStart(2, '0')}-01`
  const lastDay  = `${year}-${String(month).padStart(2, '0')}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`

  // Filter cached charges to the selected month — no network call on month switch
  const charges = allCharges.filter(c => c.due_date >= firstDay && c.due_date <= lastDay)

  // Build 12-month summaries from the full cached charge set
  const monthSummaries = buildMonthSummaries(allCharges)

  // Derive active tenancies from cached tenancy data
  const activeTenancies: ActiveTenancy[] = tenancies
    .filter(t => ['active', 'periodic', 'in_notice'].includes(t.status))
    .map(t => {
      const lead = t.tenancy_tenants.find(tt => tt.is_lead) ?? t.tenancy_tenants[0]
      const name = lead?.tenants ? `${lead.tenants.first_name} ${lead.tenants.last_name}` : '—'
      const unit = t.units ? `${t.units.properties?.name ?? ''} · ${t.units.unit_ref}` : ''
      return { id: t.id, lead_name: name, property_unit: unit }
    })

  const totalDue     = charges.reduce((s, c) => s + c.amount, 0)
  const collected    = charges.reduce((s, c) => s + c.paid_amount, 0)
  const outstanding  = totalDue - collected
  const overdueCount = charges.filter(c => c.status === 'overdue' || c.status === 'partial').length

  const subtitle = loading
    ? <Skeleton width={230} height={12} style={{ display: 'inline-block', verticalAlign: 'text-bottom' }} />
    : `${monthLabel(year, month)} · ${fmtGBP(collected)} collected of ${fmtGBP(totalDue)}`

  const thStyle: React.CSSProperties = {
    padding: '12px 12px 10px',
    fontSize: 10, fontWeight: 500, letterSpacing: '0.1em',
    textTransform: 'uppercase', color: 'var(--text-mute)', whiteSpace: 'nowrap',
  }
  const tdBase: React.CSSProperties = {
    padding: '11px 12px', fontSize: 12, borderBottom: '1px solid var(--border)',
  }

  return (
    <>
      <AppShell title="Rent Ledger" subtitle={subtitle} action={{ label: 'Record Payment', onClick: () => setShowModal(true) }} hideActionOnMobile>
        <PageWrapper>
          <motion.div variants={pageVariants} initial="hidden" animate="visible">

          {/* ── Bar chart (desktop only) ─────────────────────────────── */}
          <div className="hidden md:block">
          {monthSummaries.length > 0 && (
            <RentChart
              summaries={monthSummaries}
              selectedYear={year}
              selectedMonth={month}
              onSelect={(y, m, offset) => setMonthOffset(offset)}
            />
          )}
          </div>

          {/* ── Month navigation + KPI cards ─────────────────────────── */}
          {(() => {
            const prevBtn = (
              <button
                onClick={() => setMonthOffset(o => o - 1)}
                style={{
                  width: 30, height: 30, borderRadius: 8, flexShrink: 0,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: 'var(--surface)', border: '1px solid var(--border)',
                  color: 'var(--text-dim)', cursor: 'pointer', transition: 'color .15s',
                }}
                onMouseEnter={e => e.currentTarget.style.color = 'var(--text)'}
                onMouseLeave={e => e.currentTarget.style.color = 'var(--text-dim)'}
              >
                <IconChevronLeft size={14} strokeWidth={2} />
              </button>
            )
            const nextBtn = (
              <button
                onClick={() => setMonthOffset(o => o + 1)}
                disabled={monthOffset >= 0}
                style={{
                  width: 30, height: 30, borderRadius: 8, flexShrink: 0,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: 'var(--surface)', border: '1px solid var(--border)',
                  color: 'var(--text-dim)', cursor: monthOffset >= 0 ? 'not-allowed' : 'pointer',
                  opacity: monthOffset >= 0 ? 0.3 : 1, transition: 'color .15s, opacity .15s',
                }}
                onMouseEnter={e => { if (monthOffset < 0) e.currentTarget.style.color = 'var(--text)' }}
                onMouseLeave={e => e.currentTarget.style.color = 'var(--text-dim)'}
              >
                <IconChevronRight size={14} strokeWidth={2} />
              </button>
            )
            const monthSpan = (
              <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)', minWidth: 120, textAlign: 'center' }}>
                {monthLabel(year, month)}
              </span>
            )
            const kpiCards = (
              <>
                <KpiCard
                  label="Total Due"
                  value={fmtGBP(totalDue)}
                  sub={`${charges.length} charge${charges.length !== 1 ? 's' : ''}`}
                  loading={loading}
                />
                <KpiCard
                  label="Collected"
                  value={fmtGBP(collected)}
                  sub={totalDue > 0 ? `${Math.round((collected / totalDue) * 100)}% of total` : 'No charges yet'}
                  color="var(--mint)"
                  loading={loading}
                />
                <KpiCard
                  label="Outstanding"
                  value={fmtGBP(outstanding)}
                  sub={overdueCount > 0 ? `${overdueCount} overdue` : 'No overdue charges'}
                  color={outstanding > 0 ? 'var(--rose)' : 'var(--text)'}
                  loading={loading}
                />
              </>
            )

            return (
              <>
                {/* Desktop: nav arrows + label, KPI cards inline to the right */}
                <div className="hidden md:flex" style={{ alignItems: 'center', gap: 12, marginBottom: 16 }}>
                  {prevBtn}
                  {monthSpan}
                  {nextBtn}
                  <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginLeft: 8 }}>
                    {kpiCards}
                  </div>
                </div>

                {/* Mobile: nav arrows + label on their own row, KPI cards stacked below */}
                <div className="flex md:hidden" style={{ flexDirection: 'column', gap: 12, marginBottom: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
                    {prevBtn}
                    {monthSpan}
                    {nextBtn}
                  </div>
                  <div className="grid grid-cols-1" style={{ gap: 12 }}>
                    {kpiCards}
                  </div>
                </div>
              </>
            )
          })()}

          {/* ── Charges header row ───────────────────────────────────── */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <p style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-mute)' }}>
              Charges · {monthLabel(year, month)}
            </p>
            {activeTenancies.length > 0 && (
              <button
                onClick={() => setShowAddCharge(true)}
                style={{
                  padding: '5px 12px', borderRadius: 8, fontSize: 12, fontWeight: 500,
                  background: 'var(--surface)', border: '1px solid var(--border)',
                  color: 'var(--text-dim)', cursor: 'pointer', transition: 'color .15s, border-color .15s',
                }}
                onMouseEnter={e => { e.currentTarget.style.color = 'var(--text)'; e.currentTarget.style.borderColor = 'var(--border-2)' }}
                onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-dim)'; e.currentTarget.style.borderColor = 'var(--border)' }}
              >
                + Add charge
              </button>
            )}
          </div>

          {/* ── Charges table / cards ────────────────────────────────── */}
          {loading ? (
            <>
              {/* ── Desktop skeleton table — mirrors the real table's chrome ── */}
              <div className="hidden md:block" style={{
                background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14,
                overflow: 'hidden', backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)',
                boxShadow: '0 1px 0 rgba(255,255,255,0.06) inset, 0 8px 24px -8px rgba(0,0,0,0.28)',
              }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border)' }}>
                      <th style={{ ...thStyle, textAlign: 'left' }}>Tenant</th>
                      <th style={{ ...thStyle, textAlign: 'left' }}>Property</th>
                      <th style={{ ...thStyle, textAlign: 'left' }}>Description</th>
                      <th style={{ ...thStyle, textAlign: 'left' }}>Due</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>Amount</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>Paid</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>Balance</th>
                      <th style={{ ...thStyle, textAlign: 'left' }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[0, 1, 2, 3, 4].map((r, i, arr) => (
                      <tr key={r} style={{ borderBottom: i < arr.length - 1 ? '1px solid var(--border)' : 'none' }}>
                        <td style={tdBase}>
                          <span style={{ height: 18, display: 'flex', alignItems: 'center' }}>
                            <Skeleton width={[118, 96, 132, 104, 90][r]} height={12} />
                          </span>
                        </td>
                        <td style={tdBase}>
                          <span style={{ height: 18, display: 'flex', alignItems: 'center' }}>
                            <Skeleton width={[136, 120, 104, 144, 112][r]} height={12} />
                          </span>
                        </td>
                        <td style={tdBase}>
                          <span style={{ height: 18, display: 'flex', alignItems: 'center' }}>
                            <Skeleton width={[100, 128, 84, 116, 96][r]} height={12} />
                          </span>
                        </td>
                        <td style={tdBase}>
                          <span style={{ height: 18, display: 'flex', alignItems: 'center' }}>
                            <Skeleton width={72} height={11} />
                          </span>
                        </td>
                        <td style={tdBase}>
                          <span style={{ height: 18, display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                            <Skeleton width={56} height={12} />
                          </span>
                        </td>
                        <td style={tdBase}>
                          <span style={{ height: 18, display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                            <Skeleton width={56} height={12} />
                          </span>
                        </td>
                        <td style={tdBase}>
                          <span style={{ height: 18, display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }}>
                            <Skeleton width={48} height={12} />
                          </span>
                        </td>
                        <td style={tdBase}><Skeleton width={68} height={20} radius={999} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* ── Mobile skeleton cards — mirror the real card layout ── */}
              <div className="flex md:hidden" style={{ flexDirection: 'column', gap: 10 }}>
                {[0, 1, 2].map(r => (
                  <div key={r} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, padding: 14 }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 8 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ height: 19.5, marginBottom: 2, display: 'flex', alignItems: 'center' }}>
                          <Skeleton width={[124, 104, 138][r]} height={13} />
                        </span>
                        <span style={{ height: 17.25, display: 'flex', alignItems: 'center' }}>
                          <Skeleton width={[152, 168, 132][r]} height={11} />
                        </span>
                      </div>
                      <Skeleton width={68} height={20} radius={999} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                      <div>
                        <span style={{ height: 15, marginBottom: 3, display: 'flex', alignItems: 'center' }}>
                          <Skeleton width={78} height={10} />
                        </span>
                        <span style={{ height: 24, display: 'flex', alignItems: 'center' }}>
                          <Skeleton width={72} height={16} />
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                        <span style={{ height: 15, marginBottom: 3, display: 'flex', alignItems: 'center' }}>
                          <Skeleton width={64} height={10} />
                        </span>
                        <span style={{ height: 24, display: 'flex', alignItems: 'center' }}>
                          <Skeleton width={72} height={16} />
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : charges.length === 0 ? (
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 180,
              background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14,
              backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)',
            }}>
              <div style={{ textAlign: 'center' }}>
                <p style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)', marginBottom: 4 }}>No charges</p>
                <p style={{ fontSize: 12, color: 'var(--text-dim)' }}>No charges recorded for {monthLabel(year, month)}.</p>
              </div>
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden md:block" style={{
                background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14,
                overflow: 'hidden', backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)',
                boxShadow: '0 1px 0 rgba(255,255,255,0.06) inset, 0 8px 24px -8px rgba(0,0,0,0.28)',
              }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border)' }}>
                      <th style={{ ...thStyle, textAlign: 'left' }}>Tenant</th>
                      <th style={{ ...thStyle, textAlign: 'left' }}>Property</th>
                      <th style={{ ...thStyle, textAlign: 'left' }}>Description</th>
                      <th style={{ ...thStyle, textAlign: 'left' }}>Due</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>Amount</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>Paid</th>
                      <th style={{ ...thStyle, textAlign: 'right' }}>Balance</th>
                      <th style={{ ...thStyle, textAlign: 'left' }}>Status</th>
                    </tr>
                  </thead>
                  <motion.tbody variants={stagger} initial="hidden" animate="visible">
                    {charges.map((c, i) => {
                      const balance = c.amount - c.paid_amount
                      return (
                        <motion.tr
                          key={c.id}
                          variants={rowAnim}
                          className="crystal-table-row"
                          onClick={() => setSelectedCharge(c)}
                          style={{ borderBottom: i < charges.length - 1 ? '1px solid var(--border)' : 'none', cursor: 'pointer' }}
                        >
                          <td style={{ ...tdBase, fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap' }}>
                            {leadTenantName(c)}
                          </td>
                          <td style={{ ...tdBase, color: 'var(--text-dim)' }}>
                            {propertyUnit(c)}
                          </td>
                          <td style={{ ...tdBase, color: 'var(--text-dim)' }}>
                            {c.description || <span style={{ color: 'var(--text-mute)' }}>—</span>}
                          </td>
                          <td style={{ ...tdBase, fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>
                            {fmtDate(c.due_date)}
                          </td>
                          <td style={{ ...tdBase, fontFamily: 'var(--font-mono)', color: 'var(--text)', textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {fmtGBP(c.amount)}
                          </td>
                          <td style={{ ...tdBase, fontFamily: 'var(--font-mono)', color: 'var(--mint)', textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {c.paid_amount > 0 ? fmtGBP(c.paid_amount) : <span style={{ color: 'var(--text-mute)' }}>—</span>}
                          </td>
                          <td style={{ ...tdBase, fontFamily: 'var(--font-mono)', color: balance > 0 ? 'var(--rose)' : 'var(--text-mute)', textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {balance > 0 ? fmtGBP(balance) : '—'}
                          </td>
                          <td style={{ ...tdBase }}>
                            <StatusBadge status={c.status} />
                          </td>
                        </motion.tr>
                      )
                    })}
                  </motion.tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <motion.div className="flex md:hidden" variants={stagger} initial="hidden" animate="visible"
                style={{ flexDirection: 'column', gap: 10 }}>
                {charges.map(c => {
                  const balance = c.amount - c.paid_amount
                  return (
                    <motion.div key={c.id} variants={rowAnim}
                      onClick={() => setSelectedCharge(c)}
                      style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, padding: 14, cursor: 'pointer' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 8 }}>
                        <div>
                          <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 2 }}>{leadTenantName(c)}</p>
                          <p style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>{propertyUnit(c)}</p>
                          {c.description && (
                            <p style={{ fontSize: 11, color: 'var(--text-mute)', marginTop: 2 }}>{c.description}</p>
                          )}
                        </div>
                        <StatusBadge status={c.status} />
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                        <div>
                          <p style={{ fontSize: 10, color: 'var(--text-mute)', marginBottom: 3 }}>Due {fmtDate(c.due_date)}</p>
                          <p style={{ fontSize: 16, fontWeight: 600, fontFamily: 'var(--font-mono)', color: 'var(--text)' }}>{fmtGBP(c.amount)}</p>
                        </div>
                        {balance > 0 && (
                          <div style={{ textAlign: 'right' }}>
                            <p style={{ fontSize: 10, color: 'var(--text-mute)', marginBottom: 3 }}>Outstanding</p>
                            <p style={{ fontSize: 16, fontWeight: 600, fontFamily: 'var(--font-mono)', color: 'var(--rose)' }}>{fmtGBP(balance)}</p>
                          </div>
                        )}
                        {c.paid_amount > 0 && balance <= 0 && (
                          <div style={{ textAlign: 'right' }}>
                            <p style={{ fontSize: 10, color: 'var(--text-mute)', marginBottom: 3 }}>Paid</p>
                            <p style={{ fontSize: 16, fontWeight: 600, fontFamily: 'var(--font-mono)', color: 'var(--mint)' }}>{fmtGBP(c.paid_amount)}</p>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )
                })}
              </motion.div>
            </>
          )}

          </motion.div>

          {/* Mobile-only spacer so the fixed "+ Record Payment" bar never overlaps the last row */}
          <div className="flex md:hidden" style={{ height: 72 }} />
        </PageWrapper>
      </AppShell>

      {/* Mobile-only fixed "+ Record Payment" bar, replaces the top-right action button on mobile */}
      <div
        className="flex md:hidden"
        style={{
          position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 40,
          padding: '12px 16px calc(12px + env(safe-area-inset-bottom))',
          background: 'linear-gradient(180deg, transparent, var(--bg) 40%)',
        }}
      >
        <button
          type="button"
          onClick={() => setShowModal(true)}
          style={{
            width: '100%', height: 46, borderRadius: 10,
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            background: 'linear-gradient(180deg, var(--indigo), var(--indigo-2))',
            boxShadow: '0 4px 16px var(--glow-i)',
            color: '#fff', fontSize: 14, fontWeight: 600,
            border: 'none', cursor: 'pointer',
          }}
        >
          <IconPlus size={16} strokeWidth={2.2} />
          Record Payment
        </button>
      </div>

      <AnimatePresence>
        {showModal && orgId && activeTenancies.length > 0 && (
          <RecordPaymentModal
            orgId={orgId}
            tenancies={activeTenancies}
            onClose={() => setShowModal(false)}
            onRecorded={() => { setShowModal(false); refreshCharges() }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAddCharge && orgId && activeTenancies.length > 0 && (
          <AddChargeModal
            orgId={orgId}
            tenancies={activeTenancies}
            onClose={() => setShowAddCharge(false)}
            onAdded={() => { setShowAddCharge(false); refreshCharges() }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {selectedCharge && orgId && (
          <ChargeDetailModal
            charge={selectedCharge}
            orgId={orgId}
            payments={payments}
            onClose={() => setSelectedCharge(null)}
            onUpdated={() => { setSelectedCharge(null); refreshCharges(); refreshPayments() }}
          />
        )}
      </AnimatePresence>
    </>
  )
}
