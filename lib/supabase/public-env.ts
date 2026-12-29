/**
 * Public (browser-safe) Supabase Auth configuration.
 * Never reads the service-role secret.
 */

export type PublicSupabaseEnv = {
  url: string;
  publishableKey: string;
};

type EnvLike = Record<string, string | undefined>;

export function getPublicSupabaseEnv(env?: EnvLike): PublicSupabaseEnv | null {
  // Direct references are required for Next.js to inline NEXT_PUBLIC_* in browser bundles.
  // An explicit env argument remains available for tests and server-side callers.
  const url = (env ? env.NEXT_PUBLIC_SUPABASE_URL : process.env.NEXT_PUBLIC_SUPABASE_URL)?.trim() ?? "";
  const publishableKey =
    (env ? env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY : process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)?.trim() ||
    (env ? env.NEXT_PUBLIC_SUPABASE_ANON_KEY : process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)?.trim() ||
    "";

  if (!url || !publishableKey) {
    return null;
  }

  return { url, publishableKey };
}

export function assertPublicSupabaseEnv(env?: EnvLike): PublicSupabaseEnv {
  const resolved = getPublicSupabaseEnv(env);
  if (!resolved) {
    throw new Error("Supabase Auth není nakonfigurovaný (chybí URL nebo publishable key).");
  }
  return resolved;
}
