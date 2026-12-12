/**
 * Test environment bootstrap — loaded via --import before any test file.
 * Reads .env into process.env so Firebase and other VITE_* env vars are
 * available to Node's test runner (which has no Vite, so import.meta.env is absent).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const envPath = resolve(process.cwd(), '.env');
try {
  const lines = readFileSync(envPath, 'utf-8').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const rawVal = trimmed.slice(eqIdx + 1).trim();
    // Strip surrounding quotes if present
    const value = rawVal.startsWith('"') && rawVal.endsWith('"')
      ? rawVal.slice(1, -1)
      : rawVal.startsWith("'") && rawVal.endsWith("'")
      ? rawVal.slice(1, -1)
      : rawVal;
    if (key && !(key in process.env)) {
      process.env[key] = value;
    }
  }
} catch {
  // .env not present — CI or Cloudflare will supply vars through the environment
}
