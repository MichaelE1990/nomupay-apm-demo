import { allowedOrigin, credentials, paymentParams, preflight, refuse, reply, sendToTestGateway } from '@/lib/helpCentreRelay'

export const dynamic = 'force-dynamic'

// Help Centre, Pay by Bank step 2: POST /v1/payments on the test gateway.
// The article sends { amount, currency, country, returnUrl }; see src/lib/helpCentreRelay.js.
export function OPTIONS(request) {
  return preflight(request)
}

export async function POST(request) {
  let origin = allowedOrigin(request)
  if (!origin) return refuse(request)
  let input = await request.json().catch(() => ({}))
  let creds = credentials()
  if (creds.error) return reply(origin, { error: creds.error }, 503)
  let { params, error } = paymentParams(input, creds)
  if (error) return reply(origin, { error }, 400)
  try {
    let result = await sendToTestGateway('POST', '/v1/payments', params, creds)
    return reply(origin, result)
  } catch (e) {
    return reply(origin, { error: `Couldn't reach the test gateway: ${e.message}` }, 502)
  }
}
