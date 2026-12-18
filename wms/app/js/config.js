// Public settings only. Replace the two placeholders with your Supabase project values
// (Project Settings → API). The anon key is meant to be public: row level security protects the data.
// NEVER put the server-only key (the one that bypasses row level security), a database password or any other
// secret in this folder. scripts/check-secrets.mjs looks for them before every deploy.
export const CONFIG = {
  supabaseUrl: 'https://YOUR-PROJECT-REF.supabase.co',
  supabaseAnonKey: 'YOUR-ANON-KEY',
  // Live stock updates through Supabase Realtime. Turn off if the project does not use Realtime.
  realtime: true,
};
