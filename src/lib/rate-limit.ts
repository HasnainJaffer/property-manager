import { Ratelimit } from '@upstash/ratelimit'
import { Redis } from '@upstash/redis'

// Falls back to allow-all when Upstash env vars aren't set (local dev without
// an Upstash instance configured). Configure UPSTASH_REDIS_REST_URL and
// UPSTASH_REDIS_REST_TOKEN in production to enforce the limit.
const redis =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN,
      })
    : null

const signupRatelimit = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(15, '1 h'),
      prefix: 'ratelimit:signup',
    })
  : null

const loginRatelimit = redis
  ? new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(10, '15 m'),
      prefix: 'ratelimit:login',
    })
  : null

async function check(limiter: Ratelimit | null, label: string, ip: string) {
  if (!limiter) {
    console.warn(`Upstash env vars not set — ${label} rate limiting is disabled`)
    return { success: true, remaining: Infinity }
  }

  try {
    const { success, remaining } = await limiter.limit(ip)
    return { success, remaining }
  } catch (err) {
    console.error(`Upstash unreachable — ${label} rate limiting disabled for this request`, err)
    return { success: true, remaining: Infinity }
  }
}

export function checkSignupRateLimit(ip: string) {
  return check(signupRatelimit, 'signup', ip)
}

export function checkLoginRateLimit(ip: string) {
  return check(loginRatelimit, 'login', ip)
}

export function getClientIp(request: Request) {
  const forwardedFor = request.headers.get('x-forwarded-for')
  if (forwardedFor) return forwardedFor.split(',')[0].trim()
  return request.headers.get('x-real-ip') ?? 'unknown'
}
