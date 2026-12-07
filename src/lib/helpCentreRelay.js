// Server-only. The relay behind the Help Centre's Pay by Bank article.
//
// Browsers can't send the gateway's Authorization header from the Help Centre (the
// gateway refuses it from other websites), so the article's "Send request" buttons
// post here instead. This adds the credentials and passes the request on.
//
// - Only the Help Centre's own addresses may use it (HELP_CENTRE_ORIGINS).
// - It only ever talks to the test gateway, never live.
// - The credentials are the public Pay by Bank test ones, set in Vercel's
//   environment variables (HELP_CENTRE_PBB_ENTITY_ID, HELP_CENTRE_PBB_ACCESS_TOKEN),
//   not in this code.

const env = (k) => (process.env[k] || '').trim()

export const TEST_GATEWAY = 'https://eu-test.oppwa.com'

export const HELP_CENTRE_ORIGINS = ['https://support.nomupay.com', 'https://tp-support.zendesk.com']

const COUNTRIES = ['GB', 'AT', 'BE', 'EE', 'FR', 'DE', 'IT', 'LV', 'LT', 'NL', 'PT', 'ES']
const CURRENCIES = ['GBP', 'EUR']
export const PAYMENT_ID = /^[0-9a-f]{32}$/

// The requesting website, if it's one of the Help Centre's
export function allowedOrigin(request) {
  let origin = request.headers.get('origin') || ''
  return HELP_CENTRE_ORIGINS.includes(origin) ? origin : null
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  }
}

// The browser's check before it sends the request
export function preflight(request) {
  let origin = allowedOrigin(request)
  if (!origin) return new Response(null, { status: 403 })
  return new Response(null, { status: 204, headers: corsHeaders(origin) })
}

export function reply(origin, body, status = 200) {
  return Response.json(body, { status, headers: corsHeaders(origin) })
}

export function refuse(request) {
  return Response.json({ error: 'This relay only works from the NomuPay Help Centre.' }, { status: 403 })
}

export function credentials() {
  let id = env('HELP_CENTRE_PBB_ENTITY_ID')
  let token = env('HELP_CENTRE_PBB_ACCESS_TOKEN')
  if (!id || !token) return { error: 'The relay’s test credentials are not set on the server.' }
  return { id, token }
}

// The shopper comes back to the article they started from (a Help Centre page only)
export function returnUrl(value) {
  try {
    let url = new URL(String(value || ''))
    if (!HELP_CENTRE_ORIGINS.includes(url.origin) || !url.pathname.startsWith('/hc/')) return null
    url.hash = ''
    return url.toString()
  } catch {
    return null
  }
}

const trim = (v) => String(v ?? '').trim()

/** The payment's parameters, or an error message */
export function paymentParams(input, creds) {
  let amount = trim(input.amount || '10.00')
  let currency = trim(input.currency || 'GBP')
  let country = trim(input.country || 'GB')
  let back = returnUrl(input.returnUrl)
  if (!/^\d{1,6}\.\d{2}$/.test(amount) || Number(amount) <= 0) return { error: 'Amount must look like 10.00.' }
  if (!CURRENCIES.includes(currency)) return { error: 'Pay by Bank takes GBP or EUR.' }
  if (!COUNTRIES.includes(country)) return { error: 'bankAccount.country isn’t one Pay by Bank covers.' }
  if (!back) return { error: 'The return address must be a Help Centre page.' }
  return {
    params: [
      ['entityId', creds.id],
      ['amount', amount],
      ['currency', currency],
      ['paymentBrand', 'ACI_INSTANTPAY'],
      ['paymentType', 'DB'],
      ['bankAccount.country', country],
      ['shopperResultUrl', back],
    ],
  }
}

// A request to the test gateway
export async function sendToTestGateway(method, path, params, creds) {
  let query = new URLSearchParams(params).toString()
  let url = method === 'POST' ? `${TEST_GATEWAY}${path}` : `${TEST_GATEWAY}${path}?${query}`
  let response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${creds.token}`,
      ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: method === 'POST' ? query : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  })
  let text = await response.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = { raw: text.slice(0, 2000) }
  }
  return { httpStatus: response.status, response: data }
}
