'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { motion, AnimatePresence } from 'framer-motion'
import { IconChevronLeft, IconX, IconPlus, IconPencil, IconTrash } from '@tabler/icons-react'
import AppShell from '@/components/layout/AppShell'
import PageWrapper from '@/components/layout/PageWrapper'
import { createClient } from '@/lib/supabase/client'
import { friendlyError } from '@/lib/format-error'
import { useOrgData, type PropertyRow, type PropertyType, type TenancyRow } from '@/lib/org-data-context'
import CrystalSelect from '@/components/ui/CrystalSelect'
import CrystalDatePicker from '@/components/ui/CrystalDatePicker'
import Skeleton from '@/components/ui/Skeleton'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(d: string) {
  const [y, m, day] = d.split('-')
  return `${day}/${m}/${y}`
}

function fmtGBP(n: number) {
  return `£${n.toLocaleString('en-GB')}`
}

function daysUntil(dateStr: string): number {
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const end   = new Date(dateStr); end.setHours(0, 0, 0, 0)
  return Math.ceil((end.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
}

function certTypeLabel(type: string): string {
  const map: Record<string, string> = {
    gas_safety:  'Gas Safety Certificate',
    eicr:        'EICR',
    epc:         'EPC',
    fire_risk:   'Fire Risk Assessment',
    legionella:  'Legionella Risk Assessment',
    pat_testing: 'PAT Testing',
    asbestos:    'Asbestos Survey',
    other:       'Other',
  }
  return map[type] ?? type
}

function tenancyTypeLabel(type: string): string {
  const map: Record<string, string> = {
    ast:                  'AST',
    statutory_periodic:   'Statutory Periodic',
    contractual_periodic: 'Contractual Periodic',
    licence:              'Licence Agreement',
    other:                'Other',
  }
  return map[type] ?? type
}

function sourceLabel(source: string): string {
  if (source === 'inspection') return 'Via inspection'
  if (source === 'routine') return 'Routine check'
  return `Via ${source}`
}

function initials(first: string, last: string): string {
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
}

// ─── Badge components ─────────────────────────────────────────────────────────

function CertStatusBadge({ status }: { status: string }) {
  if (status === 'expired')       return <span className="crystal-pill arrears" style={{ fontSize: 10.5 }}>Expired</span>
  if (status === 'expiring_soon') return <span className="crystal-pill warn" style={{ fontSize: 10.5 }}>Expiring Soon</span>
  if (status === 'no_expiry')     return <span className="crystal-pill void" style={{ fontSize: 10.5 }}>No Expiry</span>
  return <span className="crystal-pill healthy" style={{ fontSize: 10.5 }}>Valid</span>
}

function CertDaysRemainingBadge({ expiryDate }: { expiryDate: string | null }) {
  if (!expiryDate) return null
  const days = daysUntil(expiryDate)
  if (days < 0)   return <span className="crystal-pill arrears" style={{ fontSize: 10.5 }}>{Math.abs(days)}d overdue</span>
  if (days <= 30) return <span className="crystal-pill arrears" style={{ fontSize: 10.5 }}>{days}d left</span>
  if (days <= 90) return <span className="crystal-pill warn"    style={{ fontSize: 10.5 }}>{days}d left</span>
  return null
}

function IssuePriorityBadge({ priority }: { priority: string }) {
  const label = priority.charAt(0).toUpperCase() + priority.slice(1)
  if (priority === 'emergency' || priority === 'urgent') {
    return <span className="crystal-pill arrears dot" style={{ fontSize: 10 }}>{label}</span>
  }
  if (priority === 'high' || priority === 'medium') {
    return <span className="crystal-pill warn" style={{ fontSize: 10 }}>{label}</span>
  }
  return <span className="crystal-pill void" style={{ fontSize: 10 }}>{label}</span>
}

function IssueStatusBadge({ status }: { status: string }) {
  if (status === 'open')        return <span className="crystal-pill arrears dot" style={{ fontSize: 10 }}>Open</span>
  if (status === 'scheduled')   return <span className="crystal-pill" style={{ fontSize: 10, color: 'var(--indigo)', borderColor: 'rgba(129,140,248,.3)', background: 'rgba(129,140,248,.08)' }}>Scheduled</span>
  if (status === 'in_progress') return <span className="crystal-pill warn" style={{ fontSize: 10 }}>In Progress</span>
  if (status === 'completed')   return <span className="crystal-pill healthy" style={{ fontSize: 10 }}>Completed</span>
  return <span className="crystal-pill void" style={{ fontSize: 10 }}>Cancelled</span>
}

function TenancyStatusBadge({ status }: { status: string }) {
  if (status === 'active')     return <span className="crystal-pill healthy dot" style={{ fontSize: 10.5 }}>Active</span>
  if (status === 'periodic')   return <span className="crystal-pill dot" style={{ fontSize: 10.5, color: 'var(--indigo)', borderColor: 'rgba(129,140,248,.3)', background: 'rgba(129,140,248,.08)' }}>Periodic</span>
  if (status === 'in_notice')  return <span className="crystal-pill warn dot" style={{ fontSize: 10.5 }}>In Notice</span>
  if (status === 'ended')      return <span className="crystal-pill void" style={{ fontSize: 10.5 }}>Ended</span>
  return <span className="crystal-pill void" style={{ fontSize: 10.5 }}>Cancelled</span>
}

function RightToRentBadge({ status, expiry }: { status: string | null; expiry: string | null }) {
  if (!status || status === 'not_applicable') return <span className="crystal-pill void" style={{ fontSize: 10.5 }}>N/A</span>
  if (status === 'not_checked') return <span className="crystal-pill arrears" style={{ fontSize: 10.5 }}>Not Checked</span>
  if (status === 'failed')      return <span className="crystal-pill arrears" style={{ fontSize: 10.5 }}>Failed</span>
  if (status === 'time_limited') {
    if (expiry) {
      const days = daysUntil(expiry)
      if (days < 0)   return <span className="crystal-pill arrears" style={{ fontSize: 10.5 }}>Expired</span>
      if (days <= 90) return <span className="crystal-pill warn" style={{ fontSize: 10.5 }}>Expiring ({days}d)</span>
    }
    return <span className="crystal-pill warn" style={{ fontSize: 10.5 }}>Time Limited</span>
  }
  return <span className="crystal-pill healthy" style={{ fontSize: 10.5 }}>UK / Settled</span>
}

function DetailStat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
      <p style={{ fontSize: 10, color: 'var(--text-mute)', margin: '0 0 3px' }}>{label}</p>
      <p style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)', fontFamily: 'var(--font-mono)', margin: 0 }}>{value}</p>
    </div>
  )
}

const cardStyle: React.CSSProperties = {
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  borderRadius: 14,
  padding: 20,
  backdropFilter: 'blur(18px)',
  WebkitBackdropFilter: 'blur(18px)',
  boxShadow: '0 1px 0 rgba(255,255,255,0.06) inset, 0 8px 24px -8px rgba(0,0,0,0.28)',
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <p style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-mute)', marginBottom: 12 }}>
      {children}
    </p>
  )
}

// ─── Shared modal helpers ─────────────────────────────────────────────────────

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

function PrefixInput({ prefix, children }: { prefix: string; children: React.ReactNode }) {
  return (
    <div style={{ position: 'relative' }}>
      <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 12, color: 'var(--text-mute)', pointerEvents: 'none' }}>
        {prefix}
      </span>
      {children}
    </div>
  )
}

// ─── Edit Property Modal (edit form + unit management + danger zone) ─────────

function EditPropertyModal({ property, isOwner, orgId, orgSlug, propertyTypes, onClose, onDeleted, onUnitAdded, onPropertyUpdated }: {
  property: PropertyRow
  isOwner: boolean
  orgId: string
  orgSlug: string
  propertyTypes: PropertyType[]
  onClose: () => void
  onDeleted: () => void
  onUnitAdded: () => void
  onPropertyUpdated: () => void
}) {
  const router = useRouter()

  const [unitTypes, setUnitTypes]     = useState<{ value: string; label: string }[]>([])
  const [showAddUnit, setShowAddUnit] = useState(false)
  const [unitForm, setUnitForm]       = useState({ unit_ref: '', unit_type_id: '', target_rent: '' })
  const [addError, setAddError]       = useState<string | null>(null)
  const [addSaving, setAddSaving]     = useState(false)
  const [editingUnitId, setEditingUnitId]   = useState<string | null>(null)
  const [editUnitForm, setEditUnitForm]     = useState({ unit_ref: '', unit_type_id: '', target_rent: '' })
  const [editUnitError, setEditUnitError]   = useState<string | null>(null)
  const [unitSaving, setUnitSaving]         = useState(false)
  const [removingUnitId, setRemovingUnitId] = useState<string | null>(null)
  const [removeUnitError, setRemoveUnitError] = useState<string | null>(null)
  const [unitRemoving, setUnitRemoving]     = useState(false)

  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting]       = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const [editForm, setEditForm] = useState({
    name: property.name,
    property_type_id: property.property_type_id ?? '',
    address_line1: property.address_line1,
    address_line2: property.address_line2 ?? '',
    city: property.city,
    county: property.county ?? '',
    postcode: property.postcode,
    purchase_price: property.purchase_price?.toString() ?? '',
    purchase_date: property.purchase_date ?? '',
    current_valuation: property.current_valuation?.toString() ?? '',
    valuation_date: property.valuation_date ?? '',
    mortgage_lender: property.mortgage_lender ?? '',
    mortgage_account_ref: property.mortgage_account_ref ?? '',
    mortgage_monthly: property.mortgage_monthly?.toString() ?? '',
    description: property.description ?? '',
    notes: property.notes ?? '',
  })
  const [editSaving, setEditSaving] = useState(false)
  const [editError, setEditError]   = useState<string | null>(null)

  useEffect(() => {
    createClient()
      .from('unit_types')
      .select('id, label')
      .order('sort_order')
      .then(({ data }) => {
        if (data) setUnitTypes(data.map(t => ({ value: t.id, label: t.label })))
      })
  }, [])

  function setEdit(k: keyof typeof editForm, v: string) {
    setEditForm(f => ({ ...f, [k]: v }))
  }

  function setUnit(k: keyof typeof unitForm, v: string) {
    setUnitForm(f => ({ ...f, [k]: v }))
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!editForm.property_type_id) { setEditError('Please select a property type.'); return }
    setEditSaving(true)
    setEditError(null)
    const { error } = await createClient().from('properties').update({
      name:                  editForm.name.trim(),
      property_type_id:      editForm.property_type_id || null,
      address_line1:         editForm.address_line1.trim(),
      address_line2:         editForm.address_line2.trim() || null,
      city:                  editForm.city.trim(),
      county:                editForm.county.trim() || null,
      postcode:              editForm.postcode.trim().toUpperCase(),
      purchase_price:        editForm.purchase_price   ? parseFloat(editForm.purchase_price)   : null,
      purchase_date:         editForm.purchase_date    || null,
      current_valuation:     editForm.current_valuation ? parseFloat(editForm.current_valuation) : null,
      valuation_date:        editForm.valuation_date || null,
      mortgage_lender:       editForm.mortgage_lender.trim() || null,
      mortgage_account_ref:  editForm.mortgage_account_ref.trim() || null,
      mortgage_monthly:      editForm.mortgage_monthly ? parseFloat(editForm.mortgage_monthly) : null,
      description:           editForm.description.trim() || null,
      notes:                 editForm.notes.trim() || null,
    }).eq('id', property.id)
    if (error) { setEditError(friendlyError(error)); setEditSaving(false); return }
    setEditSaving(false)
    onPropertyUpdated()
    onClose()
  }

  async function handleAddUnit(e: React.FormEvent) {
    e.preventDefault()
    if (!unitForm.unit_ref.trim()) { setAddError('Unit ref is required.'); return }
    if (!unitForm.unit_type_id)    { setAddError('Please select a unit type.'); return }
    setAddSaving(true)
    setAddError(null)
    const { error } = await createClient().from('units').insert({
      org_id:       orgId,
      property_id:  property.id,
      unit_type_id: unitForm.unit_type_id,
      unit_ref:     unitForm.unit_ref.trim(),
      target_rent:  unitForm.target_rent ? parseFloat(unitForm.target_rent) : null,
      status:       'vacant',
    })
    if (error) { setAddError(friendlyError(error)); setAddSaving(false); return }
    setUnitForm({ unit_ref: '', unit_type_id: '', target_rent: '' })
    setShowAddUnit(false)
    setAddSaving(false)
    onUnitAdded()
  }

  function startEditUnit(unit: { id: string; unit_ref: string; unit_type_id: string | null; target_rent: number | null }) {
    setEditingUnitId(unit.id)
    setEditUnitForm({
      unit_ref:     unit.unit_ref,
      unit_type_id: unit.unit_type_id ?? '',
      target_rent:  unit.target_rent?.toString() ?? '',
    })
    setEditUnitError(null)
    setRemovingUnitId(null)
  }

  async function handleSaveUnit(e: React.FormEvent) {
    e.preventDefault()
    if (!editUnitForm.unit_ref.trim()) { setEditUnitError('Unit ref is required.'); return }
    if (!editUnitForm.unit_type_id)    { setEditUnitError('Please select a unit type.'); return }
    setUnitSaving(true)
    setEditUnitError(null)
    const { error } = await createClient().from('units').update({
      unit_ref:     editUnitForm.unit_ref.trim(),
      unit_type_id: editUnitForm.unit_type_id,
      target_rent:  editUnitForm.target_rent ? parseFloat(editUnitForm.target_rent) : null,
    }).eq('id', editingUnitId!)
    if (error) { setEditUnitError(friendlyError(error)); setUnitSaving(false); return }
    setEditingUnitId(null)
    setUnitSaving(false)
    onUnitAdded()
  }

  async function handleRemoveUnit(unitId: string) {
    setUnitRemoving(true)
    setRemoveUnitError(null)
    const { error } = await createClient().from('units').delete().eq('id', unitId)
    if (error) { setRemoveUnitError(friendlyError(error, 'Could not remove this unit. It may still have an active tenancy.')); setUnitRemoving(false); return }
    setRemovingUnitId(null)
    setUnitRemoving(false)
    onUnitAdded()
  }

  async function handleDelete() {
    setDeleting(true)
    setDeleteError(null)
    const res = await fetch('/api/properties/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ propertyId: property.id }),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({}))
      setDeleteError(body.error ?? 'Something went wrong.')
      setDeleting(false)
      return
    }
    onDeleted()
    router.push(`/${orgSlug}/properties`)
  }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <motion.div
        className="crystal-modal-overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />

      <motion.div
        className="crystal-modal crystal-scroll"
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.16 }}
        style={{ position: 'relative', width: '100%', maxWidth: 560, maxHeight: '90vh', overflowY: 'auto' }}
      >
        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '16px 20px', borderBottom: '1px solid var(--border)',
          position: 'sticky', top: 0, background: 'var(--bg)', zIndex: 1,
        }}>
          <h2 style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', margin: 0 }}>Edit property</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              form="property-edit-form"
              type="submit"
              disabled={editSaving}
              style={{ padding: '5px 14px', borderRadius: 7, fontSize: 12.5, fontWeight: 500, background: 'linear-gradient(180deg, var(--indigo), var(--indigo-2))', boxShadow: '0 4px 14px var(--glow-i)', color: '#fff', border: 'none', cursor: 'pointer', opacity: editSaving ? 0.6 : 1 }}
            >
              {editSaving ? 'Saving…' : 'Save'}
            </button>
            <button
              onClick={onClose}
              style={{ width: 28, height: 28, borderRadius: 7, border: 'none', background: 'transparent', color: 'var(--text-mute)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'color .15s, background .15s' }}
              onMouseEnter={e => { e.currentTarget.style.color = 'var(--text)'; e.currentTarget.style.background = 'var(--surface-2)' }}
              onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-mute)'; e.currentTarget.style.background = 'transparent' }}
            >
              <IconX size={15} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 20 }}>

          <form id="property-edit-form" onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="grid grid-cols-1 md:grid-cols-2" style={{ gap: 10 }}>
              <ModalField label="Property name" required>
                <input required className="crystal-input" value={editForm.name} onChange={e => setEdit('name', e.target.value)} />
              </ModalField>
              <ModalField label="Property type">
                <CrystalSelect
                  value={editForm.property_type_id}
                  onChange={v => setEdit('property_type_id', v)}
                  options={propertyTypes.map(t => ({ value: t.id, label: t.label }))}
                  placeholder="Select type…"
                />
              </ModalField>
            </div>
            <ModalField label="Street address" required>
              <input required className="crystal-input" value={editForm.address_line1} onChange={e => setEdit('address_line1', e.target.value)} />
            </ModalField>
            <ModalField label="Address line 2">
              <input className="crystal-input" value={editForm.address_line2} onChange={e => setEdit('address_line2', e.target.value)} placeholder="e.g. Flat 3" />
            </ModalField>
            <div className="grid grid-cols-1 md:grid-cols-3" style={{ gap: 10 }}>
              <ModalField label="City" required>
                <input required className="crystal-input" value={editForm.city} onChange={e => setEdit('city', e.target.value)} />
              </ModalField>
              <ModalField label="County">
                <input className="crystal-input" value={editForm.county} onChange={e => setEdit('county', e.target.value)} />
              </ModalField>
              <ModalField label="Postcode" required>
                <input
                  required
                  className="crystal-input"
                  style={{ textTransform: 'uppercase', fontFamily: 'var(--font-mono)', letterSpacing: '0.04em' }}
                  value={editForm.postcode}
                  onChange={e => setEdit('postcode', e.target.value.toUpperCase())}
                />
              </ModalField>
            </div>

            <p style={{ fontSize: 10, fontWeight: 500, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-mute)' }}>
              Financial details — optional
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2" style={{ gap: 10 }}>
              <ModalField label="Purchase price">
                <PrefixInput prefix="£">
                  <input type="number" min="0" step="1000" className="crystal-input" style={{ paddingLeft: 22 }}
                    value={editForm.purchase_price} onChange={e => setEdit('purchase_price', e.target.value)} placeholder="175000" />
                </PrefixInput>
              </ModalField>
              <ModalField label="Purchase date">
                <CrystalDatePicker value={editForm.purchase_date} onChange={v => setEdit('purchase_date', v)} />
              </ModalField>
              <ModalField label="Current valuation">
                <PrefixInput prefix="£">
                  <input type="number" min="0" step="1000" className="crystal-input" style={{ paddingLeft: 22 }}
                    value={editForm.current_valuation} onChange={e => setEdit('current_valuation', e.target.value)} placeholder="210000" />
                </PrefixInput>
              </ModalField>
              <ModalField label="Valuation date">
                <CrystalDatePicker value={editForm.valuation_date} onChange={v => setEdit('valuation_date', v)} />
              </ModalField>
              <ModalField label="Mortgage lender">
                <input className="crystal-input" value={editForm.mortgage_lender} onChange={e => setEdit('mortgage_lender', e.target.value)} placeholder="e.g. Nationwide" />
              </ModalField>
              <ModalField label="Mortgage account ref">
                <input className="crystal-input" value={editForm.mortgage_account_ref} onChange={e => setEdit('mortgage_account_ref', e.target.value)} />
              </ModalField>
              <ModalField label="Mortgage/mo">
                <PrefixInput prefix="£">
                  <input type="number" min="0" step="10" className="crystal-input" style={{ paddingLeft: 22 }}
                    value={editForm.mortgage_monthly} onChange={e => setEdit('mortgage_monthly', e.target.value)} placeholder="620" />
                </PrefixInput>
              </ModalField>
            </div>

            <ModalField label="Description">
              <textarea
                className="crystal-input"
                style={{ minHeight: 64, resize: 'vertical', fontFamily: 'inherit' }}
                value={editForm.description}
                onChange={e => setEdit('description', e.target.value)}
              />
            </ModalField>
            <ModalField label="Notes">
              <textarea
                className="crystal-input"
                style={{ minHeight: 64, resize: 'vertical', fontFamily: 'inherit' }}
                value={editForm.notes}
                onChange={e => setEdit('notes', e.target.value)}
              />
            </ModalField>

            {editError && (
              <p style={{ fontSize: 12, padding: '8px 12px', borderRadius: 8, background: 'rgba(251,113,133,0.08)', border: '1px solid rgba(251,113,133,0.25)', color: 'var(--rose)' }}>
                {editError}
              </p>
            )}
          </form>

          {/* Units management */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <p style={{ fontSize: 10, fontWeight: 500, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-mute)', margin: 0 }}>
                Units
              </p>
              <button
                onClick={() => { setShowAddUnit(v => !v); setAddError(null) }}
                style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 7, fontSize: 12, background: 'var(--surface-2)', border: '1px solid var(--border-2)', color: 'var(--text-dim)', cursor: 'pointer', transition: 'color .15s' }}
                onMouseEnter={e => e.currentTarget.style.color = 'var(--text)'}
                onMouseLeave={e => e.currentTarget.style.color = 'var(--text-dim)'}
              >
                <IconPlus size={11} strokeWidth={2} />
                Add unit
              </button>
            </div>

            {property.units.length === 0 && !showAddUnit && (
              <p style={{ fontSize: 12.5, color: 'var(--text-mute)', padding: '8px 0' }}>
                No units yet — add one to start tracking occupancy and rent.
              </p>
            )}

            {property.units.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {property.units.map(unit => {
                  if (editingUnitId === unit.id) {
                    return (
                      <form
                        key={unit.id}
                        onSubmit={handleSaveUnit}
                        style={{ padding: '10px 12px', borderRadius: 9, background: 'var(--surface-2)', border: '1px solid var(--indigo)', display: 'flex', flexDirection: 'column', gap: 10 }}
                      >
                        <div className="grid grid-cols-1 md:grid-cols-3" style={{ gap: 8 }}>
                          <ModalField label="Unit ref" required>
                            <input required className="crystal-input" value={editUnitForm.unit_ref} onChange={e => setEditUnitForm(f => ({ ...f, unit_ref: e.target.value }))} />
                          </ModalField>
                          <ModalField label="Unit type" required>
                            <CrystalSelect value={editUnitForm.unit_type_id} onChange={v => setEditUnitForm(f => ({ ...f, unit_type_id: v }))} options={unitTypes} placeholder="Select…" />
                          </ModalField>
                          <ModalField label="Target rent">
                            <PrefixInput prefix="£">
                              <input type="number" min="0" step="10" className="crystal-input" style={{ paddingLeft: 22 }}
                                value={editUnitForm.target_rent} onChange={e => setEditUnitForm(f => ({ ...f, target_rent: e.target.value }))} placeholder="950" />
                            </PrefixInput>
                          </ModalField>
                        </div>
                        {editUnitError && (
                          <p style={{ fontSize: 12, padding: '6px 10px', borderRadius: 7, background: 'rgba(251,113,133,0.08)', border: '1px solid rgba(251,113,133,0.25)', color: 'var(--rose)' }}>
                            {editUnitError}
                          </p>
                        )}
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" onClick={() => { setEditingUnitId(null); setEditUnitError(null) }}
                            style={{ padding: '5px 11px', borderRadius: 7, fontSize: 12, background: 'var(--surface-2)', border: '1px solid var(--border-2)', color: 'var(--text-dim)', cursor: 'pointer' }}>
                            Cancel
                          </button>
                          <button type="submit" disabled={unitSaving}
                            style={{ padding: '5px 13px', borderRadius: 7, fontSize: 12, fontWeight: 500, background: 'linear-gradient(180deg, var(--indigo), var(--indigo-2))', boxShadow: '0 4px 14px var(--glow-i)', color: '#fff', border: 'none', cursor: 'pointer', opacity: unitSaving ? 0.6 : 1 }}>
                            {unitSaving ? 'Saving…' : 'Save'}
                          </button>
                        </div>
                      </form>
                    )
                  }

                  if (removingUnitId === unit.id) {
                    return (
                      <div key={unit.id} style={{ padding: '9px 12px', borderRadius: 9, background: 'var(--surface-2)', border: '1px solid rgba(251,113,133,0.3)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <p style={{ fontSize: 12.5, color: 'var(--text)', margin: 0 }}>
                          Remove <strong>{unit.unit_ref}</strong>?
                        </p>
                        {removeUnitError && (
                          <p style={{ fontSize: 12, padding: '6px 10px', borderRadius: 7, background: 'rgba(251,113,133,0.08)', border: '1px solid rgba(251,113,133,0.25)', color: 'var(--rose)', margin: 0 }}>
                            {removeUnitError}
                          </p>
                        )}
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button onClick={() => { setRemovingUnitId(null); setRemoveUnitError(null) }} disabled={unitRemoving}
                            style={{ padding: '5px 11px', borderRadius: 7, fontSize: 12, background: 'var(--surface-2)', border: '1px solid var(--border-2)', color: 'var(--text-dim)', cursor: 'pointer', opacity: unitRemoving ? 0.5 : 1 }}>
                            Cancel
                          </button>
                          <button onClick={() => handleRemoveUnit(unit.id)} disabled={unitRemoving}
                            style={{ padding: '5px 13px', borderRadius: 7, fontSize: 12, fontWeight: 500, background: 'linear-gradient(180deg, #f87171, #ef4444)', boxShadow: '0 4px 14px rgba(239,68,68,0.35)', color: '#fff', border: 'none', cursor: 'pointer', opacity: unitRemoving ? 0.6 : 1 }}>
                            {unitRemoving ? 'Removing…' : 'Remove'}
                          </button>
                        </div>
                      </div>
                    )
                  }

                  return (
                    <div key={unit.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 12px', borderRadius: 9, background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)' }}>{unit.unit_ref}</span>
                        {unit.unit_types?.label && <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>{unit.unit_types.label}</span>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {unit.target_rent != null && unit.target_rent > 0 && (
                          <span style={{ fontSize: 12, color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>{fmtGBP(unit.target_rent)}/mo</span>
                        )}
                        <span className={`crystal-pill ${unit.status === 'occupied' ? 'healthy' : unit.status === 'vacant' ? 'void' : 'warn'}`} style={{ fontSize: 10 }}>
                          {unit.status.charAt(0).toUpperCase() + unit.status.slice(1)}
                        </span>
                        <button onClick={() => startEditUnit(unit)} title="Edit unit"
                          style={{ width: 24, height: 24, borderRadius: 6, border: 'none', background: 'transparent', color: 'var(--text-mute)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'color .15s, background .15s' }}
                          onMouseEnter={e => { e.currentTarget.style.color = 'var(--indigo)'; e.currentTarget.style.background = 'rgba(129,140,248,0.1)' }}
                          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-mute)'; e.currentTarget.style.background = 'transparent' }}>
                          <IconPencil size={12} strokeWidth={1.75} />
                        </button>
                        <button onClick={() => { setRemovingUnitId(unit.id); setRemoveUnitError(null); setEditingUnitId(null) }} title="Remove unit"
                          style={{ width: 24, height: 24, borderRadius: 6, border: 'none', background: 'transparent', color: 'var(--text-mute)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'color .15s, background .15s' }}
                          onMouseEnter={e => { e.currentTarget.style.color = 'var(--rose)'; e.currentTarget.style.background = 'rgba(251,113,133,0.1)' }}
                          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-mute)'; e.currentTarget.style.background = 'transparent' }}>
                          <IconTrash size={12} strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            <AnimatePresence>
              {showAddUnit && (
                <motion.form
                  onSubmit={handleAddUnit}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.15 }}
                  style={{ overflow: 'hidden' }}
                >
                  <div style={{ paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="grid grid-cols-1 md:grid-cols-3" style={{ gap: 8 }}>
                      <ModalField label="Unit ref" required>
                        <input required className="crystal-input" value={unitForm.unit_ref} onChange={e => setUnit('unit_ref', e.target.value)} placeholder="e.g. Flat 2A" />
                      </ModalField>
                      <ModalField label="Unit type" required>
                        <CrystalSelect value={unitForm.unit_type_id} onChange={v => setUnit('unit_type_id', v)} options={unitTypes} placeholder="Select…" />
                      </ModalField>
                      <ModalField label="Target rent">
                        <PrefixInput prefix="£">
                          <input type="number" min="0" step="10" className="crystal-input" style={{ paddingLeft: 22 }}
                            value={unitForm.target_rent} onChange={e => setUnit('target_rent', e.target.value)} placeholder="950" />
                        </PrefixInput>
                      </ModalField>
                    </div>
                    {addError && (
                      <p style={{ fontSize: 12, padding: '7px 12px', borderRadius: 8, background: 'rgba(251,113,133,0.08)', border: '1px solid rgba(251,113,133,0.25)', color: 'var(--rose)' }}>
                        {addError}
                      </p>
                    )}
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" onClick={() => { setShowAddUnit(false); setAddError(null) }}
                        style={{ padding: '6px 12px', borderRadius: 7, fontSize: 12.5, background: 'var(--surface-2)', border: '1px solid var(--border-2)', color: 'var(--text-dim)', cursor: 'pointer' }}>
                        Cancel
                      </button>
                      <button type="submit" disabled={addSaving}
                        style={{ padding: '6px 14px', borderRadius: 7, fontSize: 12.5, fontWeight: 500, background: 'linear-gradient(180deg, var(--indigo), var(--indigo-2))', boxShadow: '0 4px 14px var(--glow-i)', color: '#fff', border: 'none', cursor: 'pointer', opacity: addSaving ? 0.6 : 1 }}>
                        {addSaving ? 'Adding…' : 'Add unit'}
                      </button>
                    </div>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </div>

          {/* Danger zone */}
          {isOwner && (
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16 }}>
              <p style={{ fontSize: 10, fontWeight: 500, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--rose)', marginBottom: 10, opacity: 0.7 }}>
                Danger zone
              </p>
              {!confirmDelete ? (
                <button onClick={() => setConfirmDelete(true)}
                  style={{ padding: '7px 14px', borderRadius: 8, fontSize: 13, background: 'rgba(251,113,133,0.08)', border: '1px solid rgba(251,113,133,0.2)', color: 'var(--rose)', cursor: 'pointer', transition: 'background .15s, border-color .15s' }}
                  onMouseEnter={e => { e.currentTarget.style.background = 'rgba(251,113,133,0.14)'; e.currentTarget.style.borderColor = 'rgba(251,113,133,0.35)' }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'rgba(251,113,133,0.08)'; e.currentTarget.style.borderColor = 'rgba(251,113,133,0.2)' }}>
                  Delete property
                </button>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <p style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.55 }}>
                    Delete <strong>{property.name}</strong>? This permanently removes all tenancies, compliance records, and maintenance data.
                  </p>
                  {deleteError && (
                    <p style={{ fontSize: 12, padding: '7px 12px', borderRadius: 8, background: 'rgba(251,113,133,0.08)', border: '1px solid rgba(251,113,133,0.25)', color: 'var(--rose)' }}>
                      {deleteError}
                    </p>
                  )}
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button onClick={() => { setConfirmDelete(false); setDeleteError(null) }} disabled={deleting}
                      style={{ padding: '7px 14px', borderRadius: 8, fontSize: 13, background: 'var(--surface-2)', border: '1px solid var(--border-2)', color: 'var(--text-dim)', cursor: 'pointer', opacity: deleting ? 0.5 : 1 }}>
                      Cancel
                    </button>
                    <button onClick={handleDelete} disabled={deleting}
                      style={{ padding: '7px 16px', borderRadius: 8, fontSize: 13, fontWeight: 500, background: 'linear-gradient(180deg, #f87171, #ef4444)', boxShadow: '0 4px 14px rgba(239,68,68,0.35)', color: '#fff', border: 'none', cursor: 'pointer', opacity: deleting ? 0.6 : 1 }}>
                      {deleting ? 'Deleting…' : 'Yes, delete'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  )
}

// ─── Tenant card ──────────────────────────────────────────────────────────────

function TenantCard({ tenant, isLead }: {
  tenant: { first_name: string; last_name: string; email: string | null; phone: string | null; right_to_rent_status: string | null; right_to_rent_expiry: string | null }
  isLead: boolean
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, padding: '8px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <div style={{ width: 26, height: 26, borderRadius: '50%', flexShrink: 0, background: 'linear-gradient(135deg, var(--indigo), var(--cyan))', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontSize: 9.5, fontWeight: 600, color: '#fff' }}>{initials(tenant.first_name, tenant.last_name)}</span>
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text)' }}>{tenant.first_name} {tenant.last_name}</span>
            {isLead && <span className="crystal-pill" style={{ fontSize: 9.5, color: 'var(--indigo)' }}>Lead</span>}
          </div>
          {(tenant.email || tenant.phone) && (
            <p style={{ fontSize: 11, color: 'var(--text-mute)', marginTop: 1 }}>
              {[tenant.email, tenant.phone].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      </div>
      <RightToRentBadge status={tenant.right_to_rent_status} expiry={tenant.right_to_rent_expiry} />
    </div>
  )
}

// ─── Unit card ────────────────────────────────────────────────────────────────

function UnitCard({ unit, tenancy }: {
  unit: PropertyRow['units'][number]
  tenancy: TenancyRow | undefined
}) {
  return (
    <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>{unit.unit_ref}</span>
          {unit.unit_types?.label && <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>{unit.unit_types.label}</span>}
        </div>
        <span className={`crystal-pill ${unit.status === 'occupied' ? 'healthy' : unit.status === 'vacant' ? 'void' : 'warn'}`} style={{ fontSize: 10 }}>
          {unit.status.charAt(0).toUpperCase() + unit.status.slice(1)}
        </span>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8, fontSize: 11.5, color: 'var(--text-dim)' }}>
        <span>{unit.bedrooms} bed · {unit.bathrooms} bath</span>
        <span style={{ textTransform: 'capitalize' }}>{unit.furnishing.replace('_', ' ')}</span>
        {unit.target_rent != null && unit.target_rent > 0 && (
          <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text)' }}>{fmtGBP(unit.target_rent)}/mo</span>
        )}
      </div>

      {tenancy && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <TenancyStatusBadge status={tenancy.status} />
            <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>{tenancyTypeLabel(tenancy.tenancy_type)}</span>
            <span style={{ fontSize: 11.5, color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}>
              {fmtGBP(tenancy.rent_amount)}/{tenancy.rent_frequency === 'monthly' ? 'mo' : tenancy.rent_frequency}
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 11, color: 'var(--text-mute)', marginBottom: 6 }}>
            <span>Start {fmtDate(tenancy.start_date)}</span>
            <span>{tenancy.end_date ? `End ${fmtDate(tenancy.end_date)}` : 'Rolling'}</span>
            {tenancy.deposit_amount != null && (
              <span>Deposit {fmtGBP(tenancy.deposit_amount)}{tenancy.deposit_scheme ? ` · ${tenancy.deposit_scheme.toUpperCase()}` : ''}</span>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {tenancy.tenancy_tenants.map((tt, i) => (
              tt.tenants && (
                <div key={i} style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none' }}>
                  <TenantCard tenant={tt.tenants} isLead={tt.is_lead} />
                </div>
              )
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Loading skeleton ─────────────────────────────────────────────────────────

function DetailSkeleton() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={cardStyle}>
        <Skeleton width={140} height={13} style={{ marginBottom: 8 }} />
        <Skeleton width={240} height={11} />
      </div>
      <div style={cardStyle}>
        <Skeleton width={100} height={11} style={{ marginBottom: 14 }} />
        <div className="grid grid-cols-1 md:grid-cols-3" style={{ gap: 8 }}>
          {[0, 1, 2, 3, 4, 5].map(i => (
            <div key={i} style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
              <Skeleton width={70} height={10} style={{ marginBottom: 6 }} />
              <Skeleton width={90} height={13} />
            </div>
          ))}
        </div>
      </div>
      <div style={cardStyle}>
        <Skeleton width={60} height={11} style={{ marginBottom: 14 }} />
        {[0, 1].map(i => (
          <div key={i} style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--surface-2)', border: '1px solid var(--border)', marginBottom: 8 }}>
            <Skeleton width={140} height={13} />
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function PropertyDetailPage() {
  const params = useParams()
  const propertyId = typeof params?.propertyId === 'string' ? params.propertyId : ''

  const {
    orgId, orgSlug, properties, tenancies, certs, issues, propertyTypes, currentUser, loading,
    refreshProperties,
  } = useOrgData()

  const [showEdit, setShowEdit] = useState(false)

  const property = properties.find(p => p.id === propertyId)
  const isOwner  = currentUser?.role === 'owner'

  const monthlyRent = property ? property.units.reduce((s, u) => s + (u.target_rent ?? 0), 0) : 0
  const netYield = property?.current_valuation && monthlyRent > 0
    ? (((monthlyRent * 12 - (property.mortgage_monthly ?? 0) * 12) / property.current_valuation) * 100).toFixed(1)
    : null

  const propertyCerts  = property ? certs.filter(c => c.property_id === property.id) : []
  const propertyIssues = property
    ? issues.filter(i => i.property_id === property.id && i.is_active && !i.archived_at)
    : []

  const backLink = (
    <Link
      href={`/${orgSlug}/properties`}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, color: 'var(--text-dim)', textDecoration: 'none', marginBottom: 14 }}
    >
      <IconChevronLeft size={14} strokeWidth={2} />
      Back to Properties
    </Link>
  )

  if (!loading && !property) {
    return (
      <AppShell title="Property" subtitle="">
        <PageWrapper>
          {backLink}
          <div style={{ ...cardStyle, textAlign: 'center', padding: 40 }}>
            <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>Property not found</p>
            <p style={{ fontSize: 12.5, color: 'var(--text-mute)' }}>It may have been deleted, or the link is incorrect.</p>
          </div>
        </PageWrapper>
      </AppShell>
    )
  }

  const subtitle = loading || !property
    ? <Skeleton width={220} height={12} style={{ display: 'inline-block', verticalAlign: 'text-bottom' }} />
    : `${property.address_line1}, ${property.city}, ${property.postcode}`

  return (
    <>
      <AppShell
        title={property?.name ?? 'Property'}
        subtitle={subtitle}
        action={{ label: 'Edit', onClick: () => setShowEdit(true) }}
        hideActionOnMobile
      >
        <PageWrapper>
          {backLink}

          {loading || !property ? (
            <DetailSkeleton />
          ) : (
            <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}
              style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

              {/* ── Property info ──────────────────────────────────────── */}
              <div style={cardStyle}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
                  {property.property_types && <span className="crystal-pill">{property.property_types.label}</span>}
                  {property.units.length === 0 ? (
                    <span className="crystal-pill void">No units</span>
                  ) : property.units.every(u => u.status === 'occupied') ? (
                    <span className="crystal-pill healthy">Fully occupied</span>
                  ) : property.units.every(u => u.status === 'vacant') ? (
                    <span className="crystal-pill void">Void</span>
                  ) : (
                    <span className="crystal-pill warn">Partially occupied</span>
                  )}
                </div>
                <p style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.6 }}>
                  {property.address_line1}
                  {property.address_line2 && <>, {property.address_line2}</>}
                  <br />
                  {property.city}{property.county && `, ${property.county}`}, {property.postcode}
                  {property.country !== 'GB' && `, ${property.country}`}
                </p>
                {property.description && (
                  <p style={{ fontSize: 12.5, color: 'var(--text-dim)', lineHeight: 1.6, marginTop: 10 }}>{property.description}</p>
                )}
                {property.notes && (
                  <p style={{ fontSize: 12, color: 'var(--text-mute)', lineHeight: 1.6, marginTop: 8, fontStyle: 'italic' }}>{property.notes}</p>
                )}
              </div>

              {/* ── Financial overview ─────────────────────────────────── */}
              <div style={cardStyle}>
                <SectionHeading>Financial overview</SectionHeading>
                <div className="grid grid-cols-1 md:grid-cols-3" style={{ gap: 8 }}>
                  {property.purchase_price && <DetailStat label="Purchase price" value={fmtGBP(property.purchase_price)} />}
                  {property.purchase_date && <DetailStat label="Purchased" value={fmtDate(property.purchase_date)} />}
                  {property.current_valuation && <DetailStat label="Valuation" value={fmtGBP(property.current_valuation)} />}
                  {property.valuation_date && <DetailStat label="Valued" value={fmtDate(property.valuation_date)} />}
                  {property.mortgage_lender && <DetailStat label="Mortgage lender" value={property.mortgage_lender} />}
                  {property.mortgage_monthly && <DetailStat label="Mortgage/mo" value={fmtGBP(property.mortgage_monthly)} />}
                  {monthlyRent > 0 && <DetailStat label="Total rent/mo" value={fmtGBP(monthlyRent)} />}
                  {netYield && <DetailStat label="Net yield" value={`${netYield}%`} />}
                </div>
              </div>

              {/* ── Units ───────────────────────────────────────────────── */}
              <div style={cardStyle}>
                <SectionHeading>Units</SectionHeading>
                {property.units.length === 0 ? (
                  <p style={{ fontSize: 12.5, color: 'var(--text-mute)' }}>No units yet.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {property.units.map(unit => {
                      const currentTenancy = unit.status === 'occupied'
                        ? tenancies.find(t => t.units?.id === unit.id && ['active', 'periodic', 'in_notice'].includes(t.status))
                        : undefined
                      return <UnitCard key={unit.id} unit={unit} tenancy={currentTenancy} />
                    })}
                  </div>
                )}
              </div>

              {/* ── Compliance ──────────────────────────────────────────── */}
              <div style={cardStyle}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                  <SectionHeading>Compliance</SectionHeading>
                  <Link href={`/${orgSlug}/compliance`} style={{ fontSize: 11.5, color: 'var(--indigo)', textDecoration: 'none' }}>
                    View all →
                  </Link>
                </div>
                {propertyCerts.length === 0 ? (
                  <p style={{ fontSize: 12.5, color: 'var(--text-mute)' }}>No compliance documents for this property yet.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {propertyCerts.map(c => (
                      <div key={c.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '9px 12px', borderRadius: 9, background: 'var(--surface-2)', border: '1px solid var(--border)', flexWrap: 'wrap' }}>
                        <div style={{ minWidth: 0 }}>
                          <p style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text)', margin: 0 }}>
                            {certTypeLabel(c.certificate_type)}{c.units?.unit_ref ? ` · ${c.units.unit_ref}` : ''}
                          </p>
                          <p style={{ fontSize: 11, color: 'var(--text-mute)', marginTop: 2 }}>
                            {c.reference_number ? `${c.reference_number} · ` : ''}Issued {fmtDate(c.issued_date)}
                            {c.expiry_date && ` · Expires ${fmtDate(c.expiry_date)}`}
                          </p>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <CertDaysRemainingBadge expiryDate={c.expiry_date} />
                          <CertStatusBadge status={c.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* ── Maintenance ─────────────────────────────────────────── */}
              <div style={cardStyle}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                  <SectionHeading>Maintenance</SectionHeading>
                  <Link href={`/${orgSlug}/maintenance`} style={{ fontSize: 11.5, color: 'var(--indigo)', textDecoration: 'none' }}>
                    View all →
                  </Link>
                </div>
                {propertyIssues.length === 0 ? (
                  <p style={{ fontSize: 12.5, color: 'var(--text-mute)' }}>No maintenance issues reported for this property.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {propertyIssues.map(i => (
                      <div key={i.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '9px 12px', borderRadius: 9, background: 'var(--surface-2)', border: '1px solid var(--border)', flexWrap: 'wrap' }}>
                        <div style={{ minWidth: 0 }}>
                          <p style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text)', margin: 0 }}>
                            {i.title}{i.units?.unit_ref ? ` · ${i.units.unit_ref}` : ''}
                          </p>
                          <p style={{ fontSize: 11, color: 'var(--text-mute)', marginTop: 2 }}>
                            {sourceLabel(i.source)} · Reported {fmtDate(i.reported_date)}
                          </p>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <IssuePriorityBadge priority={i.priority} />
                          <IssueStatusBadge status={i.status} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

            </motion.div>
          )}

          {/* Mobile-only spacer so the fixed "Edit" bar never overlaps the last card */}
          <div className="flex md:hidden" style={{ height: 72 }} />
        </PageWrapper>
      </AppShell>

      {/* Mobile-only fixed "Edit" bar, replaces the top-right action button on mobile */}
      {property && (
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
            onClick={() => setShowEdit(true)}
            style={{
              width: '100%', height: 46, borderRadius: 10,
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              background: 'linear-gradient(180deg, var(--indigo), var(--indigo-2))',
              boxShadow: '0 4px 16px var(--glow-i)',
              color: '#fff', fontSize: 14, fontWeight: 600,
              border: 'none', cursor: 'pointer',
            }}
          >
            <IconPencil size={16} strokeWidth={2} />
            Edit
          </button>
        </div>
      )}

      <AnimatePresence>
        {showEdit && property && orgId && (
          <EditPropertyModal
            property={property}
            isOwner={isOwner}
            orgId={orgId}
            orgSlug={orgSlug}
            propertyTypes={propertyTypes}
            onClose={() => setShowEdit(false)}
            onDeleted={() => setShowEdit(false)}
            onUnitAdded={() => refreshProperties()}
            onPropertyUpdated={() => refreshProperties()}
          />
        )}
      </AnimatePresence>
    </>
  )
}
