import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'

// Vercel Cron calls this daily (see vercel.json). Generates due `charges`
// rows from active `rent_schedules` and flips pending charges past their
// due_date to overdue — see run_rent_billing_cycle() in migration 014.
export async function GET(req: NextRequest) {
  if (process.env.CRON_SECRET) {
    const auth = req.headers.get('authorization')
    if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
      return NextResponse.json({ error: 'Unauthorised.' }, { status: 401 })
    }
  } else {
    console.warn('CRON_SECRET not set — /api/cron/generate-charges is unauthenticated')
  }

  const { data, error } = await createAdminClient().rpc('run_rent_billing_cycle')

  if (error) {
    console.error('run_rent_billing_cycle failed:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const result = data?.[0] ?? { charges_generated: 0, charges_marked_overdue: 0 }
  return NextResponse.json({ ok: true, ...result })
}
