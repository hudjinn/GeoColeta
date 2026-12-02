import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const authKey = 'geocoleta-auth'
export const supabase = url && key && key.startsWith('sb_publishable_')
  ? createClient(url, key, { auth: { storageKey: authKey, detectSessionInUrl: false, flowType: 'pkce' } }) : null

export function client() {
  if (!supabase) throw new Error('Configure a URL e a chave publicável do Supabase.')
  return supabase
}
