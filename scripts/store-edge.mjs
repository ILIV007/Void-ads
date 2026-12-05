/* Stages the Edge Add-ons submission: the zip, the 300×300 logo, the 1280×800 screenshots and the
   filled-in form, in one folder. Partner Center is interactive, so this is as far as a script goes;
   the folder is exactly what the form asks for, in the order it asks.

   node scripts/store-edge.mjs [outDir]        (default release/edge) */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'release', 'edge'));
const need = (rel) => {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) {
    console.log(`SKIP  ${rel} is missing — run npm run release && npm run store:shots && npm run icons`);
    process.exit(1);
  }
  return p;
};

const zip = need('release/void-ads-edge.zip');
const logo = need('store/logo-300.png');
const listing = need('store/edge-listing.md');
const shots = ['01-popup-dark-1280.png', '02-popup-light-1280.png', '03-settings-1280.png']
  .map((f) => [f, need(path.join('store', 'screenshots', f))]);

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'screenshots'), { recursive: true });
fs.copyFileSync(zip, path.join(out, path.basename(zip)));
fs.copyFileSync(logo, path.join(out, 'logo-300.png'));
fs.copyFileSync(listing, path.join(out, 'SUBMISSION.md'));
for (const [name, src] of shots) fs.copyFileSync(src, path.join(out, 'screenshots', name));

/* The manifest is the other half of the contract: fail here rather than in review. */
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'dist', 'edge', 'manifest.json'), 'utf8'));
const problems = [];
if (manifest.manifest_version !== 3) problems.push('manifest_version is not 3');
if (!manifest.name || manifest.name.length > 45) problems.push(`name is ${manifest.name.length} chars (max 45)`);
if (!manifest.description || manifest.description.length > 132) {
  problems.push(`description is ${(manifest.description || '').length} chars (max 132)`);
}
if (manifest.update_url) problems.push('update_url is present; the store sets it');
/* `importScripts` is how a non-module MV3 service worker loads its pieces, so it is not a finding;
   only dynamic evaluation is. */
if (/\beval\(|new Function\(/.test(
  fs.readFileSync(path.join(root, 'dist', 'edge', 'background', 'sw.js'), 'utf8')
)) problems.push('background evaluates a string at runtime');

const rows = fs.readdirSync(out, { recursive: true })
  .filter((f) => fs.statSync(path.join(out, f)).isFile())
  .map((f) => `${f}  ${Math.round(fs.statSync(path.join(out, f)).size / 1024)} KB`);
console.log(rows.join('\n'));
console.log(problems.length
  ? `\nPROBLEM  ${problems.join('; ')}`
  : `\nedge submission staged in ${out} — form text is SUBMISSION.md, nothing left but Partner Center`);
process.exit(problems.length ? 1 : 0);
