import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

for (const file of ['src/components/layout/Footer.tsx', 'src/components/home/TechnicianCTA.tsx',
  'src/pages/JoinTechnician.tsx', 'src/pages/TechnicianRegister.tsx']) {
  const source = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  assert.doesNotMatch(source, /₹\s*(?:49|50)|(?:require|pay)\s+(?:a\s+|the\s+)?(?:registration|joining)\s+fee/i, file);
}
const auth = await readFile(new URL('../supabase/functions/technician-auth/index.ts', import.meta.url), 'utf8');
assert.match(auth, /Email verification is required/);
const migration = await readFile(new URL('../supabase/migrations/20261126110000_remove_technician_joining_fee_triggers.sql', import.meta.url), 'utf8');
assert.match(migration, /DROP TRIGGER IF EXISTS trg_enforce_technician_registration_fee/);
assert.match(migration, /DROP TRIGGER IF EXISTS trg_lock_deposit_on_approval/);
assert.doesNotMatch(migration, /\b(?:truncate|delete\s+from|drop\s+(?:table|column))\b/i);
console.log('PASS technician copy and migration match free onboarding; email verification retained');
