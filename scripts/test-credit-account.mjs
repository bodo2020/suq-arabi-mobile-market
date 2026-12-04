// node --experimental-strip-types scripts/test-credit-account.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { hasCreditAccount, entryText, egp } = await import('../src/lib/receivables.ts');
const account = (balance, credit_enabled) => ({ accounts: [{ balance, credit_enabled }] });
assert.deepEqual([null, { accounts: [] }, account(0, false), account(0, true), account(25, false)].map(hasCreditAccount), [false, false, false, true, true], 'shown only with open credit or money owed');
const charge = entryText({ entry_type: 'charge', paid_on_sale: 50, invoice_total: 75, payment_breakdown: null });
assert.equal(charge.label, 'شراء آجل');
assert.ok(charge.note.includes(egp(75)) && charge.note.includes(egp(50)));
const payment = entryText({ entry_type: 'payment', paid_on_sale: null, payment_breakdown: [{ name: 'نقدي', base_amount: 20, merchant_fee_amount: 9 }], description: 'ملاحظة داخلية' });
assert.deepEqual(payment, { label: 'سداد', note: `نقدي ${egp(20)}` }, 'no staff notes or shop fees on the customer screen');
assert.match(readFileSync('src/App.tsx', 'utf8'), /path="\/credit"/);
assert.match(readFileSync('src/pages/Account.tsx', 'utf8'), /hasCreditAccount\(credit\.data\)[\s\S]{0,120}to="\/credit"/);
assert.doesNotMatch(readFileSync('src/lib/deviceQueryCache.ts', 'utf8'), /customer-credit/, 'debts are never saved on the phone');
console.log('PASS credit account: shown only to credit customers, plain statement lines');
