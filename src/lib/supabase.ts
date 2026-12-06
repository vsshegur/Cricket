import { createClient } from '@supabase/supabase-js'
export const sb = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY)
export const msg = (e: any) => e?.code === '23505' ? 'That already exists.' : e?.message?.includes('Failed to fetch') ? 'You are offline. Changes were not saved.' : e?.message || 'Something went wrong'
