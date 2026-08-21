import { createServerClient } from '@supabase/ssr'
import { type CookieOptions } from '@supabase/ssr'
import { NextRequest, NextResponse } from 'next/server'
import { checkSignupRateLimit, getClientIp } from '@/lib/rate-limit'
import { friendlyError } from '@/lib/format-error'
import { createAdminClient } from '@/lib/supabase/admin'

export async function POST(request: NextRequest) {
  const { success } = await checkSignupRateLimit(getClientIp(request))

  if (!success) {
    return NextResponse.json(
      { error: 'Too many signup attempts. Please try again in an hour.' },
      { status: 429 }
    )
  }

  const { email, password, firstName, lastName, next } = await request.json()

  const pendingCookies: Array<{ name: string; value: string; options: CookieOptions }> = []

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            pendingCookies.push({ name, value, options: options ?? {} })
          )
        },
      },
    }
  )

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { first_name: firstName, last_name: lastName },
      emailRedirectTo: `${new URL(request.url).origin}/auth/callback?next=${encodeURIComponent(next ?? '/onboarding')}`,
    },
  })

  if (error) {
    return NextResponse.json({ error: friendlyError(error, 'Could not create your account. Please try again.') }, { status: 400 })
  }

  // Supabase returns { user: null, session: null } with no error both when the email is
  // already registered and (e.g. when the confirmation email couldn't be sent) for other
  // silent failures. listUsers() has no email filter, so pull the list and check confirmation
  // status directly rather than assuming every null/null response means "already registered".
  if (!data.user && !data.session) {
    const admin = createAdminClient()
    const { data: userList } = await admin.auth.admin.listUsers({ perPage: 10000 })
    const existing = userList?.users.find(u => u.email?.toLowerCase() === email.toLowerCase())

    if (existing?.email_confirmed_at ?? existing?.confirmed_at) {
      return NextResponse.json(
        { error: 'An account with this email already exists. Please sign in instead.' },
        { status: 409 }
      )
    }

    if (existing) {
      // Unconfirmed signup already on file for this email — resend the confirmation link
      // instead of telling them to sign in, since they have no usable account yet.
      await supabase.auth.resend({
        type: 'signup',
        email,
        options: {
          emailRedirectTo: `${new URL(request.url).origin}/auth/callback?next=${encodeURIComponent(next ?? '/onboarding')}`,
        },
      })
      const response = NextResponse.json({ hasSession: false })
      pendingCookies.forEach(({ name, value, options }) => {
        response.cookies.set(name, value, options)
      })
      return response
    }

    return NextResponse.json(
      { error: 'Could not create your account. Please try again.' },
      { status: 400 }
    )
  }

  const response = NextResponse.json({ hasSession: !!data.session })
  pendingCookies.forEach(({ name, value, options }) => {
    response.cookies.set(name, value, options)
  })

  return response
}
