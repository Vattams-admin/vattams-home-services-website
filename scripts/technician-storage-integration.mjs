// Run only against a fresh local Supabase stack. No production credentials.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";

const manifest = JSON.parse(readFileSync(process.argv[2], "utf8"));
const { API_URL: apiUrl, ANON_KEY: anon, SERVICE_ROLE_KEY: service } = manifest;
assert.match(apiUrl ?? "", /^http:\/\/(127\.0\.0\.1|localhost):[0-9]{2,5}\/?$/, "Only a loopback test stack is allowed");
assert.ok(anon && service && anon !== service, "The CLI must provide distinct local test keys");
const origin = new URL(apiUrl).origin;
const options = { auth: { autoRefreshToken: false, persistSession: false }, global: { fetch: (input, init) => {
  assert.equal(new URL(typeof input === "string" || input instanceof URL ? input : input.url).origin, origin);
  return fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(10_000) });
} } };
const trusted = createClient(origin, service, options);
const visitor = createClient(origin, anon, options);
const fixture = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lWQAAAAASUVORK5CYII=", "base64");
const denied = async (url) => {
  assert.equal(new URL(url).origin, origin);
  const r = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000) });
  assert.ok([400,401,403,404].includes(r.status), "Private Storage request must be rejected");
};
for (const [bucket, name] of [["technician-photos", "profile_photo"], ["technician-docs", "test_document"]]) {
  const path = "e78fc839-be7e-4630-9817-73b08a95481f/" + name;
  const svcBucket = trusted.storage.from(bucket);
  const anonBucket = visitor.storage.from(bucket);
  const meta = await trusted.storage.getBucket(bucket);
  assert.ok(!meta.error && meta.data?.public === false, "Test bucket must be private");
  const uploaded = await svcBucket.upload(path, fixture, { contentType: "image/png", cacheControl: "0" });
  assert.ok(!uploaded.error && uploaded.data?.path === path, "Trusted fixture upload failed");
  const anonymousUpload = await anonBucket.upload(path + "-anon", fixture, { contentType: "image/png" });
  assert.ok(anonymousUpload.error, "Anonymous upload must be rejected");
  const anonymousSign = await anonBucket.createSignedUrl(path, 10);
  assert.ok(anonymousSign.error, "Anonymous signing must be rejected");
  assert.ok((await anonBucket.download(path)).error, "Anonymous object download must be rejected");
  await denied(anonBucket.getPublicUrl(path).data.publicUrl);
  const signed = await svcBucket.createSignedUrl(path, 2);
  assert.ok(!signed.error && signed.data?.signedUrl, "Service should issue a signed link");
  assert.equal(new URL(signed.data.signedUrl).origin, origin);
  const opened = await fetch(signed.data.signedUrl, {cache:"no-store", redirect:"error", signal: AbortSignal.timeout(10_000)});
  assert.equal(opened.status, 200);
  assert.deepEqual(Buffer.from(await opened.arrayBuffer()), fixture);
  await delay(3500);
  await denied(signed.data.signedUrl);
  console.log("PASS " + bucket + ": anonymous access denied; signed read returns the fixture and expires.");
}
