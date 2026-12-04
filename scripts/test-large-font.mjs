// node scripts/test-large-font.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
// a phone set to a very large font must not break the app, and still gets somewhat larger text
assert.match(read('scripts/prepare-android-back.mjs'), /Math\.min\(getResources\(\)\.getConfiguration\(\)\.fontScale, 1\.15f\)[\s\S]{0,120}setTextZoom/);
const name = read('src/components/categories/category-tiles.css').match(/\.cat-tile__name \{[\s\S]*?\n\}/)[0];
assert.doesNotMatch(name, /anywhere|break-all|break-word/, 'category names never break inside a word');
const phone = read('src/components/auth/EgyptPhoneField.tsx');
assert.ok(phone.includes('placeholder="اكتب رقم موبايلك"'));
assert.doesNotMatch(phone, /placeholder="[0-9 ]+"/, 'no sample number that looks like a saved one');
// everywhere: no stylesheet may cut a word just to make room (order numbers and e-mails keep their own break-all class)
const { readdirSync } = await import('node:fs');
for (const file of readdirSync('src', { recursive: true }).filter(name => String(name).endsWith('.css')))
  assert.doesNotMatch(read('src/' + String(file).replaceAll(String.fromCharCode(92), '/')), /overflow-wrap:\s*anywhere|word-break:\s*(break-all|break-word)/, String(file));
console.log('PASS large font is capped, category names stay whole, the phone box asks in words');
