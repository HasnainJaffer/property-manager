import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServerClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { friendlyError } from '@/lib/format-error'

export async function POST(req: NextRequest) {
  const { propertyId } = await req.json()
  if (!propertyId) {
    return NextResponse.json({ error: 'Missing propertyId.' }, { status: 400 })
  }

  // Authenticate caller
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorised.' }, { status: 401 })

  // Resolve the property's org and verify the caller is an owner
  const { data: property } = await supabase
    .from('properties')
    .select('org_id')
    .eq('id', propertyId)
    .single()

  if (!property) return NextResponse.json({ error: 'Property not found.' }, { status: 404 })

  const { data: profile } = await supabase
    .from('profiles')
    .select('roles ( name )')
    .eq('user_id', user.id)
    .eq('org_id', property.org_id)
    .single()

  const role = (profile?.roles as unknown as { name: string } | null)?.name
  if (role !== 'owner') {
    return NextResponse.json({ error: 'Only owners can delete properties.' }, { status: 403 })
  }

  // Use the SECURITY DEFINER function to cascade-delete everything.
  // This runs as the postgres role, bypassing per-table GRANT issues.
  const admin = createAdminClient()
  const { error } = await admin.rpc('delete_property_cascade', { p_property_id: propertyId })

  if (error) {
    return NextResponse.json(
      { error: friendlyError(error, 'Could not delete this property. Please try again.') },
      { status: 500 }
    )
  }

  return NextResponse.json({ ok: true })
}
