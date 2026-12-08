import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const source = await readFile(new URL("../supabase/functions/admin-data/index.ts", import.meta.url), "utf8");
assert.ok(source.includes("Booking OTPs and action capabilities must never reach browser clients"));
assert.ok(source.includes("if (/(^|_)(otp|otp_code|verification_code|booking_action_token)(_|$)/i.test(key)) continue;"));
assert.ok(source.includes('"payment_action_token"'));
assert.ok(source.includes('"password_hash"'));
process.stdout.write("PASS admin-data sensitive OTP and capability redaction contract\n");

// Execute the production sanitizer and response writer on synthetic JSON only.
const { runInNewContext } = await import('node:vm');
const { stripTypeScriptTypes } = await import('node:module');
const start = source.indexOf('function sanitizeSensitiveFields');
const end = source.indexOf('Deno.serve', start);
assert.ok(start >= 0 && end > start);
const output = runInNewContext(stripTypeScriptTypes(source.slice(start, end)) + '\nout', {
  Response, corsHeaders: {},
});
const response = output({ bookings: [{ id: 'fixture', start_otp: 'synthetic',
  Complete_OTP: 'synthetic', nested: [{ verification_code: 'synthetic',
    booking_action_token: 'synthetic', payment_action_token: 'synthetic', status: 'confirmed' }] }],
  bank_account_number: '0000001234' });
assert.deepEqual(await response.json(), {
  bookings: [{ id: 'fixture', nested: [{ status: 'confirmed' }] }],
  bank_account_number: '••••1234',
});
process.stdout.write('PASS synthetic response excludes sensitive fields and preserves ordinary booking data\n');
