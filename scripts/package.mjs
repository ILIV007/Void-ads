/* Package the built extension into release zips with STABLE names.

   Stable names matter: the Pages site links to
     https://github.com/ILIV007/Void-ads/releases/latest/download/void-ads-chrome.zip
   which only resolves if every release ships an asset with exactly that name.

   Usage: node scripts/package.mjs [outDir] */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(root, 'release'));
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function collect(dir, rel = '') {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    /* Chrome drops _metadata/ into an unpacked directory; it is not ours to ship. */
    if (entry.name === '_metadata') continue;
    const full = path.join(dir, entry.name);
    const name = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...collect(full, name));
    else files.push({ full, name });
  }
  return files;
}

function zip(dir, outPath) {
  const files = collect(dir).sort((a, b) => a.name.localeCompare(b.name));
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const file of files) {
    const raw = fs.readFileSync(file.full);
    const deflated = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const data = useDeflate ? deflated : raw;
    const name = Buffer.from(file.name, 'utf8');
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);            /* version needed */
    local.writeUInt16LE(0x0800, 6);        /* UTF-8 names */
    local.writeUInt16LE(useDeflate ? 8 : 0, 8);
    local.writeUInt16LE(0, 10);            /* time */
    local.writeUInt16LE(0, 12);            /* date */
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, data);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(useDeflate ? 8 : 0, 10);
    entry.writeUInt16LE(0, 12);
    entry.writeUInt16LE(0, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt16LE(0, 30);
    entry.writeUInt16LE(0, 32);
    entry.writeUInt16LE(0, 34);
    entry.writeUInt16LE(0, 36);
    entry.writeUInt32LE(0, 38);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);

    offset += local.length + name.length + data.length;
  }

  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);

  fs.writeFileSync(outPath, Buffer.concat([...chunks, directory, end]));
  return { files: files.length, bytes: fs.statSync(outPath).size };
}

fs.mkdirSync(outDir, { recursive: true });
const checksums = [];
const distRoot = path.join(root, 'dist');
const targets = fs.existsSync(distRoot)
  ? fs.readdirSync(distRoot).filter((d) => fs.existsSync(path.join(distRoot, d, 'manifest.json'))).sort()
  : [];
if (!targets.length) {
  console.error('no dist targets — run npm run build first');
  process.exit(1);
}
for (const target of targets) {
  const dir = path.join(distRoot, target);
  const name = `void-ads-${target}.zip`;
  const zipPath = path.join(outDir, name);
  const { files, bytes } = zip(dir, zipPath);
  const digest = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
  checksums.push(`${digest}  ${name}`);
  console.log(`${name}  v${version}  ${files} files  ${(bytes / 1024).toFixed(1)} KB  ${digest.slice(0, 12)}`);
}

/* Provenance and checksums travel with the zips: anyone can verify a download
   without trusting the release page. */
fs.writeFileSync(path.join(outDir, 'SHA256SUMS.txt'), checksums.join('\n') + '\n');
const builtAt = new Date().toISOString();
fs.writeFileSync(path.join(outDir, 'build-info.txt'), [
  `void ads ${version}`,
  `built ${builtAt}`,
  `node ${process.version}`,
  `targets ${targets.join(', ')}`,
  `static rules ${JSON.parse(fs.readFileSync(path.join(root, 'rules', 'void-ads.json'), 'utf8')).length}`,
  ''
].join('\n'));
console.log('SHA256SUMS.txt, build-info.txt');
