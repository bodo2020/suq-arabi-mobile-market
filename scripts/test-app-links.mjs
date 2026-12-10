// node scripts/test-app-links.mjs
// Shop links: what the app opens for a tapped link, and which link "share" sends.
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = await mkdtemp(path.join(os.tmpdir(), 'app-links-'));
const entry = path.join(tmp, 'entry.ts');
// JSON.stringify keeps Windows paths (C:\...) valid inside the import strings.
const src = file => JSON.stringify(path.join(root, 'src', file));
await writeFile(entry, `
  export { appPathFromLink } from ${src('lib/appLinks.ts')};
  export { getBaseUrl, getCurrentUrl, PUBLIC_SITE_URL } from ${src('utils/urlUtils.ts')};
`);
const out = path.join(tmp, 'bundle.mjs');
await build({
  entryPoints: [entry], bundle: true, format: 'esm', platform: 'neutral', outfile: out, logLevel: 'silent',
  alias: { '@': path.join(root, 'src') },
  define: { 'import.meta.env.VITE_PUBLIC_SITE_URL': 'undefined' },
  mainFields: ['module', 'main'],
});

const setPage = (href, native = false) => {
  const url = new URL(href);
  globalThis.window = globalThis;
  globalThis.location = url;
  // @capacitor/core tells the app from a browser by the Android bridge object.
  if (native) globalThis.androidBridge = { postMessage() {} };
  else delete globalThis.androidBridge;
};
setPage('https://localhost/');
const m = await import(pathToFileURL(out).href);

// Tapped links -> in-app route
assert.equal(m.appPathFromLink('https://shop.super-marko.workers.dev/product/abc-123?store=7'), '/product/abc-123?store=7');
assert.equal(m.appPathFromLink('https://shop.super-marko.workers.dev'), '/');
assert.equal(m.appPathFromLink('https://shop.super-marko.workers.dev/'), '/');
assert.equal(m.appPathFromLink('https://shop.super-marko.workers.dev/offers'), '/offers');
assert.equal(m.appPathFromLink('https://shop.super-marko.workers.dev/privacy.html'), null); // plain page, not a screen
assert.equal(m.appPathFromLink('http://shop.super-marko.workers.dev/product/1'), null);      // https only
assert.equal(m.appPathFromLink('https://evil.example/product/1'), null);
assert.equal(m.appPathFromLink('https://shop.super-marko.workers.dev.evil.example/product/1'), null);
assert.equal(m.appPathFromLink('not a link'), null);
assert.equal(m.appPathFromLink(undefined), null);

// Share links use the public site, also inside the app (whose own address is https://localhost)
assert.equal(m.PUBLIC_SITE_URL, 'https://shop.super-marko.workers.dev');
setPage('https://localhost/product/abc?unit=bulk', true);
assert.equal(m.getCurrentUrl(), 'https://shop.super-marko.workers.dev/product/abc?unit=bulk');
setPage('https://shop.super-marko.workers.dev/product/abc');
assert.equal(m.getCurrentUrl(), 'https://shop.super-marko.workers.dev/product/abc');
setPage('https://suq-arabi.lovable.app/product/abc');
assert.equal(m.getCurrentUrl(), 'https://shop.super-marko.workers.dev/product/abc');
setPage('http://localhost:8080/product/abc'); // the dev server keeps its own address
assert.equal(m.getBaseUrl(), 'http://localhost:8080');

// The website serves the Android verification file for the app's package
const links = JSON.parse(await readFile(path.join(root, 'public/.well-known/assetlinks.json'), 'utf8'));
assert.equal(links[0].target.package_name, 'com.elmadawy.market.customer');
assert.ok(links[0].relation.includes('delegate_permission/common.handle_all_urls'));
for (const fp of links[0].target.sha256_cert_fingerprints) assert.match(fp, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
// Play App Signing keys (Play Console > App integrity > App signing) and the upload key (test APKs)
for (const prefix of ['9B:58:E0', '60:AA:95', '4D:EF:79']) {
  assert.ok(links[0].target.sha256_cert_fingerprints.some(fp => fp.startsWith(prefix)), `missing key ${prefix}`);
}

await rm(tmp, { recursive: true, force: true });
console.log('app links: all checks passed');
