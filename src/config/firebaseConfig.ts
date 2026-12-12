/**
 * Firebase client configuration loaded from Vite build-time environment variables.
 *
 * Set these in Cloudflare Pages → Settings → Environment Variables (Build variables):
 *
 *   VITE_FIREBASE_API_KEY
 *   VITE_FIREBASE_AUTH_DOMAIN
 *   VITE_FIREBASE_PROJECT_ID
 *   VITE_FIREBASE_APP_ID
 *   VITE_FIREBASE_STORAGE_BUCKET
 *   VITE_FIREBASE_MESSAGING_SENDER_ID
 *   VITE_FIREBASE_DATABASE_ID
 *   VITE_FIREBASE_OAUTH_CLIENT_ID
 *
 * For local development copy .env.example to .env and fill in the values.
 * The .env file is gitignored — never commit real keys.
 */

// import.meta.env is Vite-only. In Node (tests, server-side) fall back to process.env.
// VITE_ prefix is stripped from process.env names since dotenv loads them without it.
function env(viteKey: string, nodeKey?: string): string {
  if (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string> }).env) {
    return ((import.meta as { env: Record<string, string> }).env)[viteKey] ?? '';
  }
  // In Node runtime: try the VITE_-prefixed name first, then the bare nodeKey fallback
  return process.env[viteKey] ?? (nodeKey ? process.env[nodeKey] ?? '' : '');
}

const firebaseConfig = {
  apiKey: env('VITE_FIREBASE_API_KEY'),
  authDomain: env('VITE_FIREBASE_AUTH_DOMAIN'),
  projectId: env('VITE_FIREBASE_PROJECT_ID'),
  appId: env('VITE_FIREBASE_APP_ID'),
  storageBucket: env('VITE_FIREBASE_STORAGE_BUCKET'),
  messagingSenderId: env('VITE_FIREBASE_MESSAGING_SENDER_ID'),
  firestoreDatabaseId: env('VITE_FIREBASE_DATABASE_ID'),
  oAuthClientId: env('VITE_FIREBASE_OAUTH_CLIENT_ID'),
  recaptchaSiteKey: env('VITE_FIREBASE_RECAPTCHA_SITE_KEY'),
  measurementId: env('VITE_FIREBASE_MEASUREMENT_ID'),
};

export default firebaseConfig;
