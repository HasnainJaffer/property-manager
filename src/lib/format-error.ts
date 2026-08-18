// Translates raw Postgres/Supabase errors into plain-English copy.
// Never render error.message directly in the UI — it exposes schema/internals.

const FIELD_LABELS: Record<string, string> = {
  // properties
  property_type_id: 'a property type',
  name: 'a name',
  address_line1: 'an address',
  city: 'a city',
  postcode: 'a postcode',
  // units
  unit_type_id: 'a unit type',
  unit_ref: 'a unit reference',
  // organisations
  organisation_type_id: 'a portfolio type',
  // people / roles
  role_id: 'a role',
  org_id: 'an organisation',
  first_name: 'a first name',
  last_name: 'a last name',
  email: 'an email address',
  // tenancies
  unit_id: 'a unit',
  start_date: 'a start date',
  rent_amount: 'a rent amount',
  // rent / charges / payments
  tenancy_id: 'a tenancy',
  charge_type: 'a charge type',
  due_date: 'a due date',
  amount: 'an amount',
  payment_date: 'a payment date',
  // compliance
  property_id: 'a property',
  certificate_type: 'a certificate type',
  issued_date: 'an issue date',
  expiry_date: 'an expiry date',
  // maintenance
  title: 'a title',
  priority: 'a priority',
}

const FALLBACK = 'Something went wrong. Please try again.'

interface SupabaseLikeError {
  code?: string
  message?: string
}

function fieldLabel(column: string): string {
  return FIELD_LABELS[column] ?? `a value for "${column}"`
}

/** Formats a Supabase/Postgres (or auth) error into a message safe to show a non-technical user. */
export function friendlyError(error: unknown, fallback: string = FALLBACK): string {
  if (!error || typeof error !== 'object') return fallback
  const err = error as SupabaseLikeError
  const message = err.message ?? ''

  const notNull = message.match(/null value in column "([^"]+)"/)
  if (err.code === '23502' || notNull) {
    return notNull ? `Please enter ${fieldLabel(notNull[1])}.` : 'Please fill in all required fields.'
  }

  if (err.code === '23503' || /violates foreign key constraint/.test(message)) {
    return "This can't be completed because it's linked to other records. Remove or update those first."
  }

  if (err.code === '23505' || /duplicate key value violates unique constraint/.test(message)) {
    return 'This already exists.'
  }

  if (err.code === '23514' || /violates check constraint/.test(message)) {
    return "That value isn't valid. Please check your entry and try again."
  }

  // Common Supabase Auth error strings
  if (/password should be at least/i.test(message)) return 'Password must be at least 6 characters.'
  if (/unable to validate email address/i.test(message)) return 'Please enter a valid email address.'
  if (/(rate limit|too many requests)/i.test(message)) return 'Too many attempts. Please wait a moment and try again.'

  return fallback
}
