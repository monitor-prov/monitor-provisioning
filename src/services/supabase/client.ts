import { createClient } from '@supabase/supabase-js';

// Mempertahankan project Supabase KAWAL existing (public URL & publishable anon key).
// Dapat dioverride melalui .env (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY).
const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://ohloibtkhmgwhuupexwc.supabase.co';
const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_AqA03XQByyFZA4d77C6sZg_zzIe04ZO';

export const sbClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
