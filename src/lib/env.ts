/**
 * Accept the key names the Vercel ↔ Supabase integration may create, so no manual renaming is needed.
 * New-style keys (sb_publishable_…, sb_secret_…) are tried FIRST: once the legacy anon/service_role keys
 * are disabled in Supabase, they still exist in Vercel but are rejected ("Invalid API key").
 */
const pick = (...names: string[]) => names.map((n) => process.env[n]).find((v) => v && v.trim()) || undefined;
export const SB_URL = () => pick("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL");
export const SB_ANON = () => pick("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_PUBLISHABLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY");
export const SB_SERVICE = () => pick("SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY");
