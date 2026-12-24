import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
function load(path, modules = {}) {
  const code = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = { exports: {}, require: name => { assert.ok(modules[name], `unexpected import ${name}`); return modules[name]; } };
  vm.runInNewContext(code, context, { filename: path });
  return context.exports;
}
const purchase = load('../src/lib/productPurchase.ts');
const { planReorder, reorderableIds } = load('../src/lib/reorder.ts', { '@/lib/productPurchase': purchase });
const { productsCount } = load('../src/lib/arabicCount.ts');
const { rankOffers } = load('../src/lib/offers.ts', { '@/lib/productPurchase': purchase });
const plain = value => JSON.parse(JSON.stringify(value));

const product = (id, extra = {}) => ({ id, name: id, price: 10, quantity: 20, ...extra });
const summary = plan => plan.add.map(line => [line.product.id, line.quantity, line.is_bulk, line.weighted]);

// Pieces, weights (kilos in the order, grams in the bag) and cartons.
{
  const plan = planReorder(
    [
      { product_id: 'milk', quantity: 3 },
      { product_id: 'cheese', quantity: 0.25, unit_of_measure: 'weight' },
      { product_id: 'cola', quantity: 2, is_bulk: true },
      { product_id: 'cola', quantity: 1 },
    ],
    [product('milk'), product('cheese', { barcode_type: 'scale', quantity: 4.5 }), product('cola', { bulk_enabled: true, bulk_quantity: 6, bulk_price: 50 })],
  );
  assert.deepEqual(plain(summary(plan)), [['milk', 3, false, false], ['cheese', 250, false, true], ['cola', 2, true, false], ['cola', 1, false, false]]);
  assert.deepEqual(plain([plan.missing, plan.short, plan.already]), [[], [], 0]);
}

// Never more than the stock; gone or unknown products are named, not dropped silently.
{
  const plan = planReorder(
    [
      { product_id: 'milk', quantity: 9 }, { product_id: 'tea', quantity: 1 },
      { product_id: 'gone', product_name: 'شاي قديم', quantity: 1 }, { name: 'من غير رقم', quantity: 1 },
      { product_id: 'partner', name: 'منتج متجر تاني', quantity: 1, source_kind: 'marketplace' },
    ],
    [product('milk', { quantity: 4 }), product('tea', { quantity: 0 })],
  );
  assert.deepEqual(plain(summary(plan)), [['milk', 4, false, false]]);
  assert.deepEqual(plain(plan.short), ['milk']);
  assert.deepEqual(plain(plan.missing), ['tea', 'شاي قديم', 'من غير رقم', 'منتج متجر تاني']);
}

// Carton no longer sold as a carton: not swapped for one piece.
{
  const plan = planReorder([{ product_id: 'cola', name: 'cola', quantity: 1, is_bulk: true }], [product('cola')]);
  assert.equal(plan.add.length, 0);
  assert.deepEqual(plain(plan.missing), ['cola']);
}

// Tapping twice adds only the difference.
{
  const items = [{ product_id: 'milk', quantity: 3 }, { product_id: 'tea', quantity: 1 }];
  const products = [product('milk'), product('tea')];
  const bag = [{ product: { id: 'milk' }, quantity: 1 }, { product: { id: 'tea' }, quantity: 5 }];
  const plan = planReorder(items, products, bag);
  assert.deepEqual(plain(summary(plan)), [['milk', 2, false, false]]);
  assert.equal(plan.already, 1);
  // The same product as a carton in the bag is a different line.
  assert.equal(planReorder(items, products, [{ product: { id: 'milk' }, quantity: 9, is_bulk: true }]).add[0].quantity, 3);
}

// The same product on two lines of an invoice is one line in the bag.
assert.deepEqual(plain(summary(planReorder([{ product_id: 'milk', quantity: 1 }, { product_id: 'milk', quantity: 2 }], [product('milk')]))), [['milk', 3, false, false]]);
assert.deepEqual(plain(reorderableIds([{ product_id: 'a' }, { product_id: 'a' }, { product_id: 'b', source_kind: 'marketplace' }, {}])), ['a']);

// Counting words.
assert.deepEqual([1, 2, 3, 10, 11, 61].map(productsCount), ['منتج واحد', 'منتجين', '٣ منتجات', '١٠ منتجات', '١١ منتج', '٦١ منتج']);

// Offers: real discounts in stock only, biggest first, photo-less last.
assert.deepEqual(plain(rankOffers([
  product('ten', { offer_price: 9, image_urls: ['x'] }),
  product('half', { offer_price: 5, image_urls: ['x'] }),
  product('nophoto', { offer_price: 1 }),
  product('out', { offer_price: 1, quantity: 0, image_urls: ['x'] }),
  product('dearer', { offer_price: 12, image_urls: ['x'] }),
  product('none', { image_urls: ['x'] }),
]).map(item => item.id)), ['half', 'ten', 'nophoto']);

console.log('Reorder and offers tests passed');
