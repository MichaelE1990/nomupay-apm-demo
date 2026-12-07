import { PAYMENT_ID, allowedOrigin, credentials, preflight, refuse, reply, sendToTestGateway } from '@/lib/helpCentreRelay'

export const dynamic = 'force-dynamic'

// Help Centre, Pay by Bank step 4: GET /v1/payments/{id} on the test gateway.
// The article sends { id }; see src/lib/helpCentreRelay.js.
export function OPTIONS(request) {
  return preflight(request)
}

export async function POST(request) {
  let origin = allowedOrigin(request)
  if (!origin) return refuse(request)
  let { id } = await request.json().catch(() => ({}))
  if (!PAYMENT_ID.test(String(id || ''))) return reply(origin, { error: 'The payment ID must be 32 characters.' }, 400)
  let creds = credentials()
  if (creds.error) return reply(origin, { error: creds.error }, 503)
  try {
    let result = await sendToTestGateway('GET', `/v1/payments/${id}`, [['entityId', creds.id]], creds)
    return reply(origin, result)
  } catch (e) {
    return reply(origin, { error: `Couldn't reach the test gateway: ${e.message}` }, 502)
  }
}
