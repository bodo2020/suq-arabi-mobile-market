// Checks for the redesigned home (layout v2): run with npm run test:home-v2
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { cleanAddressLabel, readHomeLayout } = await import('../src/components/home2/homeLayout.ts');
const { rankOffers, offerSaving, cartSavings } = await import('../src/components/home2/offerRanking.ts');

// The header never shows a phone number, in any digit style or spacing.
assert.equal(cleanAddressLabel('الزعفران، شارع المدرسة، 01012345678'), 'الزعفران، شارع المدرسة');
assert.equal(cleanAddressLabel('+20 101 234 5678 - الزعفران'), 'الزعفران');
assert.equal(cleanAddressLabel('الزعفران ٠١٠١٢٣٤٥٦٧٨'), 'الزعفران');
assert.equal(cleanAddressLabel('شارع 15 مايو، عمارة 3'), 'شارع 15 مايو، عمارة 3');
assert.equal(cleanAddressLabel('عمارة ٣، الدور ٢ - ٠١١٢٣٤٥٦٧٨٩'), 'عمارة ٣، الدور ٢');
assert.equal(cleanAddressLabel(null), '');

// Without a browser the layout stays the current one.
assert.equal(readHomeLayout(), 'v1');

// Offers: only real discounts with stock, biggest saving first, no duplicates.
const p = (id, price, offer_price, quantity = 5) => ({ id, name: id, price, offer_price, quantity });
const ranked = rankOffers([p('a', 25, 15), p('b', 1000, 800), p('c', 50, 50), p('d', 130, 95, 0), p('b', 1000, 800), p('e', 35, 27)]);
assert.deepEqual(ranked.map(x => x.id), ['b', 'a', 'e']);
assert.equal(offerSaving(p('x', 10, 0)), 0);
assert.equal(offerSaving(p('x', 10, 12)), 0);

// Bag savings: pieces by count, weighed goods by kilo, cartons and marketplace left out.
const item = (product, quantity, extra = {}) => ({ product, quantity, ...extra });
assert.equal(cartSavings([
  item(p('a', 25, 15), 2),
  item(p('w', 200, 150), 500, { unit_of_measure: 'weight' }),
  item(p('k', 100, 80), 1, { is_bulk: true }),
  item(p('m', 100, 80), 1, { commerce_source: 'marketplace' }),
  item(p('n', 40, 0), 3),
]), 45);

// The current home stays the default and the new one never replaces it by accident.
const index = readFileSync(new URL('../src/pages/Index.tsx', import.meta.url), 'utf8');
assert.match(index, /HomeErrorBoundary fallback=\{currentHome\}/);
assert.match(index, /v2 \? \(/);

console.log('home v2: all checks passed');
