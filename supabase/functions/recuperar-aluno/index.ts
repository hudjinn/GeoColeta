import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const reply = (status: number, body: Record<string, string>) => Response.json(body, { status, headers })
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const authOptions = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply(405, { error: 'Use POST.' })
  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return reply(401, { error: 'Entre com sua conta.' })

  try {
    const body = await request.json().catch(() => null)
    if (typeof body?.campaignId !== 'string' || typeof body?.studentId !== 'string' ||
        !uuid.test(body.campaignId) || !uuid.test(body.studentId)) return reply(400, { error: 'Selecione campanha e aluno.' })

    const url = Deno.env.get('SUPABASE_URL')
    const publicKey = Deno.env.get('SUPABASE_ANON_KEY')
    const adminKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !publicKey || !adminKey) return reply(500, { error: 'Serviço indisponível.' })

    const caller = createClient(url, publicKey, { auth: authOptions, global: { headers: { Authorization: authorization } } })
    const identity = await caller.auth.getUser(authorization.slice(7))
    if (identity.error || !identity.data.user) return reply(401, { error: 'Entre com sua conta.' })

    const { data, error } = await caller.rpc('gc_campaign_recovery_students', {
      p_campaign_id: body.campaignId, p_student_id: body.studentId,
    })
    if (error) return reply(503, { error: 'Não foi possível verificar a campanha.' })
    if (data?.[0]?.student_id !== body.studentId) return reply(403, { error: 'Aluno fora da campanha autorizada.' })

    const admin = createClient(url, adminKey, { auth: authOptions })
    const account = await admin.auth.admin.getUserById(body.studentId)
    const email = account.data.user?.email
    if (account.error || !email) return reply(404, { error: 'Conta indisponível.' })

    const recovery = await admin.auth.admin.generateLink({ type: 'recovery', email })
    const code = recovery.data?.properties?.email_otp
    if (recovery.error || !code) return reply(503, { error: 'Não foi possível gerar o código.' })
    return reply(200, { code })
  } catch {
    return reply(500, { error: 'Serviço indisponível.' })
  }
})
