// Public settings. Defaults are placeholders: the app asks for the real project URL and anon key on first launch
// and keeps them on the device (see connection.js). You may also put your values here for a web-only deployment.
// The anon key is meant to be public: row level security protects the data.
// NEVER put the server-only key (the one that bypasses row level security), a database password or any other
// secret in this folder. scripts/check-secrets.mjs looks for them before every deploy.
import { readStored } from './connection.js';

const DEFAULTS = {
  supabaseUrl: 'https://YOUR-PROJECT-REF.supabase.co',
  supabaseAnonKey: 'YOUR-ANON-KEY',
  // Live stock updates through Supabase Realtime. Turned off on the setup screen if the project does not use it.
  realtime: true,
};

export const CONFIG = { ...DEFAULTS, ...(readStored() || {}) };
