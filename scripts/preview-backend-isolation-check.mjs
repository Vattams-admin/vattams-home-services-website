import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'vattams-preview-isolation-'));
const productionHost = 'nfcibyprftnowaiwlxxc.supabase.co';
try {
  const build = (overrides) => spawnSync(process.execPath,
    ['node_modules/vite/bin/vite.js', 'build', '--outDir', dir, '--emptyOutDir'], {
      env: { ...process.env, CF_PAGES_BRANCH: 'candidate-test', VITE_SUPABASE_URL: '',
        VITE_SUPABASE_ANON_KEY: '', ...overrides },
      encoding: 'utf8',
    });
  const missing = build({});
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /preview requires a separate Supabase URL/);
  const vercel = build({ CF_PAGES_BRANCH: '', VERCEL_ENV: 'preview' });
  assert.notEqual(vercel.status, 0);
  assert.match(vercel.stderr, /preview requires a separate Supabase URL/);
  const prod = build({ VITE_SUPABASE_URL: 'https://' + productionHost, VITE_SUPABASE_ANON_KEY: 'sb_publishable_fixture' });
  assert.notEqual(prod.status, 0);
  assert.match(prod.stderr, /must use a non-production HTTPS/);
  const secret = build({ VITE_SUPABASE_URL: 'https://staging.example.invalid', VITE_SUPABASE_ANON_KEY: 'sb_secret_fixture' });
  assert.notEqual(secret.status, 0);
  assert.match(secret.stderr, /must be a public Supabase key/);
  const staging = build({ VITE_SUPABASE_URL: 'https://staging.example.invalid', VITE_SUPABASE_ANON_KEY: 'sb_publishable_fixture' });
  assert.equal(staging.status, 0, staging.stderr);
  const assets = readdirSync(join(dir, 'assets')).filter(name => name.endsWith('.js'));
  const bundle = assets.map(name => readFileSync(join(dir, 'assets', name), 'utf8')).join('\n');
  assert.ok(bundle.includes('https://staging.example.invalid'));
  assert.ok(!bundle.includes(productionHost), 'Preview JavaScript must not contain the production backend.');
  console.log('PASS Cloudflare preview requires a separate backend, blocks secret keys, and bundles no production endpoint');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
