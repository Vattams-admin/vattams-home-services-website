import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { acListedPrices, inspectionAmount, inspectionDistanceKm, quoteOnlyAppliance, serviceEnquiryLink } from '../src/lib/serviceEnquiries.ts';
const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
assert.deepEqual(acListedPrices.map(x => [x.name, x.amount]), [
  ['Installation (Indoor + Outdoor)', 1500], ['Installation (Indoor Only)', 800],
  ['Uninstallation', 800], ['Deep Cleaning', 1400], ['General Service', 600],
  ['Gas Filling (Full)', 3000],
]);
assert.equal(inspectionAmount, 400);
assert.equal(inspectionDistanceKm, 10);
assert.equal(quoteOnlyAppliance('Washing machines'), 'Washing machine');
assert.equal(quoteOnlyAppliance('Fridge repair'), 'Refrigerator');
assert.equal(quoteOnlyAppliance('AC'), null);
for (const appliance of ['Washing machine', 'Refrigerator']) {
  const url = new URL(serviceEnquiryLink(appliance));
  assert.equal(url.origin, 'https://wa.me');
  assert.equal(url.pathname, '/916374068296');
  assert.match(url.searchParams.get('text'), /inspection.*repair quote/i);
  assert.ok(!url.searchParams.get('text').includes('₹400'), 'The message must not treat inspection as the repair price.');
}
const booking = read('src/pages/Booking.tsx');
assert.match(booking, /const customerCategoryOrder = \['AC Service'\]/);
assert.match(booking, /<InspectionQuoteOptions \/>/);
const priceCards = read('src/components/CustomerServicePriceCards.tsx');
assert.match(priceCards, /This is the inspection charge only/);
assert.doesNotMatch(priceCards, /customer_service_prices|\/payment/);
console.log('PASS brochure rates match; washing machine and fridge are quote-only.');
