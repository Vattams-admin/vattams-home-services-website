import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const client = await readFile(new URL('../src/lib/notifications.ts', import.meta.url), 'utf8');
const edge = await readFile(new URL('../supabase/functions/technician-data/index.ts', import.meta.url), 'utf8');
const ui = await readFile(new URL('../src/components/NotificationCenter.tsx', import.meta.url), 'utf8');
const calls = [];
const base = { title: 'Fixture', message: 'Synthetic only', is_read: false };
const exports = {};
runInNewContext(ts.transpileModule(client, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, verbatimModuleSyntax: false },
}).outputText, {
  exports,
  require: (name) => name.endsWith('/supabase')
    ? { SUPABASE_URL: 'https://test.invalid', SUPABASE_ANON_KEY: 'synthetic' }
    : { adminData: () => { throw new Error('Must not select the admin session'); } },
  sessionStorage: { getItem: () => 'synthetic-session' },
  fetch: async (_url, options) => {
    const request = JSON.parse(options.body);
    calls.push(request);
    return { ok: true, json: async () => ({
      notifications: [
        { ...base, id: 'wallet', technician_id: 't-1', created_at: '2026-12-02T00:00:00Z' },
        { ...base, id: 'not-theirs', technician_id: 't-2', created_at: '2026-12-03T00:00:00Z' },
      ],
      jobNotifications: [
        { ...base, id: 'job', recipient_type: 'technician', recipient_id: 't-1', created_at: '2026-12-01T00:00:00Z' },
      ],
    }) };
  },
});
const rows = await exports.fetchNotifications('technician', 't-1');
assert.deepEqual(Array.from(rows, row => row.id), ['wallet', 'job']);
for (const row of rows) {
  assert.equal(await exports.markAsRead(row.id, 'technician', row.technicianSource), true);
}
assert.deepEqual(calls.slice(1).map(({ notification_id, source }) => [notification_id, source]),
  [['wallet', 'wallet'], ['job', 'job']]);
assert.equal(await exports.markAsRead('wallet', 'technician'), false);
assert.equal(calls.length, 3);
assert.match(ui, /markAsRead\(row\.id, recipientType, row\.technicianSource\)/);
assert.match(edge, /notificationsResult,jobNotificationsResult\]=await Promise\.all/);
assert.match(edge, /from\("technician_notifications"\)[^\n]+\n\s*supabase\.from\("notifications"\)/);
assert.match(edge, /const table=source==="job"\?"notifications":"technician_notifications"/);
assert.match(edge, /update\(source==="job"\?\{is_read:true,read_at:[^,]+,status:"read"\}:\{is_read:true\}\)/);
console.log('PASS wallet and job notifications load and mark as read through their own sources');
