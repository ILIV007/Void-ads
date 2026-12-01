/* Keep the published site in step with the generated brand assets.

   Pages serves docs/ only, so anything the site displays has to live inside it:
   the icon states and the screenshots are copied here, never referenced from
   src/ or from raw.githubusercontent.com.

   Usage: node scripts/sync-site.mjs */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const docs = path.join(root, 'docs');
const brandDir = path.join(docs, 'brand');
const shotDir = path.join(docs, 'shots');

fs.mkdirSync(brandDir, { recursive: true });
fs.mkdirSync(shotDir, { recursive: true });

const copies = [
  ['src/icons/icon512.png', 'brand/icon512.png'],
  ['src/icons/icon128.png', 'brand/icon128.png'],
  ['src/icons/icon128-off.png', 'brand/icon128-off.png'],
  ['src/icons/logo.svg', 'brand/logo.svg'],
  ['src/icons/logo-off.svg', 'brand/logo-off.svg']
];

let copied = 0;
for (const [from, to] of copies) {
  const source = path.join(root, from);
  if (!fs.existsSync(source)) {
    console.warn(`skip ${from} (not generated yet)`);
    continue;
  }
  const target = path.join(docs, to);
  fs.copyFileSync(source, target);
  copied += 1;
  console.log(`${to}  ${(fs.statSync(target).size / 1024).toFixed(1)} KB`);
}

/* Screenshots are written by scripts/shoot-pages.mjs into .shots/ by default. */
const shotsSource = path.resolve(process.argv[2] || path.join(root, '.shots'));
if (fs.existsSync(shotsSource)) {
  for (const name of fs.readdirSync(shotsSource)) {
    if (!name.endsWith('.png')) continue;
    fs.copyFileSync(path.join(shotsSource, name), path.join(shotDir, name));
    copied += 1;
    console.log(`shots/${name}`);
  }
} else {
  console.warn(`skip screenshots (${path.relative(root, shotsSource)} does not exist yet)`);
}

console.log(`${copied} files synced into docs/`);
