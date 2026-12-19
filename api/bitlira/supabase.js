import { createClient } from '@supabase/supabase-js'

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

if (!supabaseUrl || !serviceRoleKey) {
  console.warn('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
}

export const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
})

export function getBitliraConfig() {
  return {
    baseUrl: process.env.BITLIRA_BASE_URL || 'https://knziapi.bitknz.com',
    apiKey: process.env.BITLIRA_API_KEY
  }
}

export async function ensureWallet({ telegramId, username = null, firstName = null }) {
  const numericTgId = Number(telegramId)
  if (!Number.isFinite(numericTgId) || numericTgId <= 0) {
    throw new Error('telegramId غير صالح')
  }

  const { data: existing, error: selectError } = await supabaseAdmin
    .from('wallets')
    .select('*')
    .eq('telegram_id', numericTgId)
    .maybeSingle()

  if (selectError) throw selectError
  if (existing) return existing

  const { data: created, error: insertError } = await supabaseAdmin
    .from('wallets')
    .insert({
      telegram_id: numericTgId,
      username,
      first_name: firstName,
      balance_lira: 0
    })
    .select('*')
    .single()

  if (insertError) throw insertError
  return created
}
