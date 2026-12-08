import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const origin = "https://private-photo-test.example";
const ownPath = "31fb3a25-8a6b-4d7c-b7cb-470ee7a6528a/profile_photo";
const otherPath = "cea6ed71-9db3-4f5c-8b6c-3836b4614547/profile_photo";
const oldPhotoUrl = origin + "/storage/v1/object/public/technician-photos/" + otherPath;
const signedUrl = origin + "/storage/v1/object/sign/technician-photos/synthetic?token=local-only";
const signs = [];
let failSigning = false;
const expiry = new Date(Date.now() + 60_000).toISOString();
const techs = {
  own: { id: "own", status: "active", profile_photo_url: ownPath },
  other: { id: "other", status: "active", profile_photo_url: oldPhotoUrl },
  pending: { id: "pending", status: "pending" },
  invalid: { id: "invalid", status: "active", profile_photo_url: oldPhotoUrl.replace(origin, "https://unrelated.example") },
};
const rows = {
  admin_auth_sessions: {
    good: { admin_id: "owner", expires_at: expiry },
    malformed: { admin_id: "owner", expires_at: "invalid" },
    expired: { admin_id: "owner", expires_at: "2026-01-01T00:00:00Z" },
    staff: { admin_id: "staff", expires_at: expiry },
  },
  admin_users: {
    owner: { id: "owner", role: "super_admin", is_active: true },
    staff: { id: "staff", role: "staff", is_active: true },
  },
  technician_auth_sessions: {
    good: { technician_id: "own", expires_at: expiry },
    pending: { technician_id: "pending", expires_at: expiry },
  },
  technicians: techs,
};
const client = {
  from(table) {
    let id;
    const result = () => ({ data: rows[table]?.[id] ?? null, error: null });
    return {
      select() { return this; },
      eq(key, value) { if (["id", "token"].includes(key)) id = value; return this; },
      order() { return this; },
      limit() { return this; },
      maybeSingle: async () => result(),
      single: async () => result(),
      then: (resolve) => resolve({ data: [], error: null }),
    };
  },
  storage: {
    from(bucket) {
      return { async createSignedUrl(path, ttl) {
        signs.push({ bucket, path, ttl });
        return failSigning ? { data: null, error: new Error("fixture Storage unavailable") }
          : { data: { signedUrl }, error: null };
      } };
    },
  },
};
globalThis.__photoFixtureClient = client;
let handler;
globalThis.Deno = {
  env: { get: (key) => key === "SUPABASE_URL" ? origin : "fixture-only" },
  serve: (fn) => { handler = fn; },
};
const source = (path) => readFileSync(new URL("../supabase/functions/" + path, import.meta.url), "utf8");
const dataModule = (code) => "data:text/javascript;base64," + Buffer.from(ts.transpileModule(code, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText).toString("base64");
const photoModuleUrl = dataModule(source("_shared/technician-profile-photo.ts"));
const { resolveProfilePhotoPath } = await import(photoModuleUrl);
assert.equal(resolveProfilePhotoPath(ownPath, origin), ownPath);
assert.equal(resolveProfilePhotoPath(oldPhotoUrl, origin), otherPath);
assert.equal(resolveProfilePhotoPath(origin + "/storage/v1/object/public/technician-photos/0000000000/profile_photo.jpg", origin), "0000000000/profile_photo.jpg");
for (const invalid of [oldPhotoUrl.replace(origin, "https://unrelated.example"),
  oldPhotoUrl.replace("technician-photos", "technician-docs"),
  oldPhotoUrl + "?token=stale", ownPath.replace("profile_photo", "aadhaar")]) {
  assert.equal(resolveProfilePhotoPath(invalid, origin), null);
}
async function serve(file) {
  await import(dataModule(source(file)
    .replace("../_shared/technician-profile-photo.ts", photoModuleUrl)
    .replace(/^import .*["']jsr:.*$/gm, "")
    .replace(/^import .*createClient.*$/gm, "const createClient = () => globalThis.__photoFixtureClient;")
    .replace(/^import .*bcrypt.*$/gmi, "const bcrypt = {};")));
  return handler;
}
const admin = await serve("technician-auth/index.ts");
const tech = await serve("technician-data/index.ts");
const invoke = (fn, path, body) => fn(new Request(origin + "/" + path, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
}));
const getPhoto = (token, adminId = "owner", technicianId = "other") =>
  invoke(admin, "doc-url", { admin_id: adminId, admin_session_token: token, technician_id: technicianId, doc_type: "profile_photo" });
for (const token of ["", "unknown", "malformed", "expired"]) assert.equal((await getPhoto(token)).status, 401);
assert.equal((await getPhoto("good", "someone-else")).status, 401);
assert.equal((await getPhoto("staff", "staff")).status, 401);
assert.equal((await getPhoto("good", "owner", "invalid")).status, 410);
assert.equal(signs.length, 0, "rejected requests must not call Storage");
const adminPhoto = await getPhoto("good");
assert.equal(adminPhoto.status, 200);
assert.equal(adminPhoto.headers.get("cache-control"), "no-store");
assert.deepEqual(await adminPhoto.json(), { url: signedUrl });
assert.deepEqual(signs.pop(), { bucket: "technician-photos", path: otherPath, ttl: 300 });
const account = (token) => invoke(tech, "technician-data", { action: "account", session_token: token, technician_id: "other" });
assert.equal((await account("invalid")).status, 401);
assert.equal((await (await account("pending")).json()).technician.profile_photo_url, undefined);
assert.equal(signs.length, 0, "pending and unauthorized accounts must not sign");
const own = await account("good");
assert.equal(own.status, 200);
assert.equal(own.headers.get("cache-control"), "no-store");
const data = await own.json();
assert.equal(data.technician.id, "own");
assert.equal(data.technician.profile_photo_url, signedUrl);
assert.deepEqual(signs.pop(), { bucket: "technician-photos", path: ownPath, ttl: 300 });
failSigning = true;
assert.equal((await getPhoto("good")).status, 503);
assert.equal((await (await account("good")).json()).technician.profile_photo_url, null);
console.log("PASS private photo access: authenticated admin, own active technician session, five-minute expiry, legacy paths, and safe Storage failure.");
