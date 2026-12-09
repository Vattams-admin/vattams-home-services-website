import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const previewBranch = 'fix/live-booking-fallback-20261209';
const enquiryPreview = process.env.CF_PAGES === '1' && process.env.CF_PAGES_BRANCH === previewBranch;

if (!enquiryPreview) {
  const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
  const result = spawnSync(process.execPath, [vite, 'build', ...process.argv.slice(2)], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}

// Do not bundle the app, copy public files, or read any backend variables.
// The production app and its preview-backend guard remain unchanged.
const { acListedPrices, inspectionAmount, inspectionDistanceKm, serviceEnquiryLink, servicePhone } = await import('../src/lib/serviceEnquiries.ts');
const destination = new URL('../dist/', import.meta.url);
const money = (amount) => '₹' + amount.toLocaleString('en-IN');
const escape = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const link = (appliance, label) => `<a class="action" href="${escape(serviceEnquiryLink(appliance))}">${label}</a>`;
const items = acListedPrices.map(({name,amount}) => `<div><dt>${escape(name)}</dt><dd>${money(amount)}</dd></div>`).join('');
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Rates preview | VATTAMS Home Services</title>
<style>
:root{font:16px/1.55 system-ui,sans-serif;color:#182334;background:#f6f3eb}
*{box-sizing:border-box}body{margin:0}.wrap{width:min(100% - 2rem,64rem);margin:auto}
header{background:linear-gradient(135deg,#080f1e,#12284a);color:#fff;padding:2.75rem 0 2.6rem}
.brand{margin:0;color:#f0cf8a;font-size:.83rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase}
h1,h2{font-family:Georgia,serif;line-height:1.13}h1{font-size:clamp(2.3rem,7vw,4rem);margin:.45rem 0 .7rem}
h2{font-size:1.55rem;margin:.3rem 0 .8rem}p{margin:.35rem 0 0}.lede{color:#d9e4f5;max-width:43ch}
main{padding:1.4rem 0 2rem}.notice{margin:0 0 1.05rem;padding:.6rem .85rem;border-left:4px solid #aa7836;background:#fff9e9;border-radius:.2rem;color:#533b16}
.grid{display:grid;grid-template-columns:1.12fr 1fr;gap:1rem;align-items:start}
article{min-width:0;background:#fff;border:1px solid #e5d9bf;border-radius:1rem;padding:clamp(1rem,4vw,1.6rem);box-shadow:0 6px 20px #2418070a}
dl{margin:0 0 1rem}dl div{display:flex;justify-content:space-between;align-items:baseline;gap:1rem;padding:.54rem 0;border-bottom:1px solid #ede6d8}dd{margin:0;font-weight:750;white-space:nowrap}
.amount{font-size:2.15rem;font-weight:750;line-height:1.1;margin:.9rem 0 .6rem}.amount small{font-size:1rem}
.detail{color:#4a5666}.links{display:flex;flex-wrap:wrap;gap:.55rem;margin-top:1rem}
.action{display:inline-flex;align-items:center;min-height:44px;padding:.5rem .8rem;border-radius:.55rem;background:#122442;color:white;font-weight:650;text-decoration:none;font-size:.9rem}
.action:focus-visible{outline:3px solid #a4701a;outline-offset:3px}.call{background:#f4e7c6;color:#261b0b}footer{color:#515964;font-size:.87rem;padding:0 0 2rem}
@media(max-width:48rem){.grid{grid-template-columns:1fr}.links .action{min-width: min(100%, 14rem)}}
</style>
</head>
<body>
<header><div class="wrap"><p class="brand">VATTAMS Home Services</p><h1>Service prices &amp; repair enquiries</h1><p class="lede">Check listed AC rates, or ask about an inspection for your appliance.</p></div></header>
<main class="wrap">
<p class="notice"><strong>Preview only.</strong> No online payment, GST collection, or booking confirmation.</p>
<div class="grid">
<article aria-labelledby="ac-heading"><h2 id="ac-heading">AC service price list</h2><dl>${items}</dl>
<p class="detail">Confirm your area, availability and total charge before booking.</p>
<div class="links">${link('AC','Ask about AC service')}</div></article>
<article aria-labelledby="inspection-heading"><h2 id="inspection-heading">Repair inspection</h2>
<p class="amount">${money(inspectionAmount)} <small>within ${inspectionDistanceKm} km</small></p>
<p>For AC, washing machine and refrigerator. This is the inspection charge only.</p>
<p class="detail">Washing machine and refrigerator repairs are quoted after diagnosis. A WhatsApp enquiry is not a confirmed booking.</p>
<div class="links">${link('Washing machine','Washing machine inspection')}${link('Refrigerator','Refrigerator inspection')}<a class="action call" href="${servicePhone}">Call 63740 68296</a></div>
</article>
</div>
</main>
<footer class="wrap">Coverage and appointments are confirmed before service.</footer>
</body></html>`;
rmSync(destination, { recursive: true, force: true });
mkdirSync(destination, { recursive: true });
writeFileSync(new URL('index.html', destination), html);
writeFileSync(new URL('_redirects', destination), '/services /index.html 200\n/booking /index.html 200\n');
writeFileSync(new URL('_headers', destination), "/*\n  X-Robots-Tag: noindex, nofollow\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\n");
console.log('Built the isolated Call/WhatsApp Cloudflare preview; no backend or payment code included.');
