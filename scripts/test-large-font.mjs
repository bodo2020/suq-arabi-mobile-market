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
console.log('PASS large font is capped, category names stay whole, the phone box asks in words');
