/* Icon + logo generator. No dependencies: hand-rolled PNG encoder, analytic
   shapes, and a 4x4 supersampled raster so every size is clean.

   The artwork is the designer's, to the pixel:
     disc      circle r=256 on a 512 canvas, black, transparent outside
     ring      M 222 400 A 166 166 0 1 1 290 400  (stroke 37, round caps, opening at bottom)
     ON only   shield   M 256 160 ... Z  with a 98x44 r12 slot rotated -30deg cut out
     metal     linear gradient across the box: #f5f6f8 -> #ffffff at 48% -> #c9cdd3

   Usage: node scripts/make-icons.mjs */
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';

const outDir = path.join(import.meta.dirname, '..', 'src', 'icons');
fs.mkdirSync(outDir, { recursive: true });

const BOX = 512;
const CENTER = 256;

/* ---------- the designer's numbers, in canvas pixels ---------- */
/* The designer draws the ring centre at y=237.5 on a 512 canvas, which leaves the
   mark 18px high once the opening is cut. Centring the mark's own bounding box
   inside the disc is what reads as centred, so the whole group is nudged down. */
const MARK_DY = 24;
const RING_C = { x: 256, y: 237.5 + MARK_DY };
const RING_R = 166;
const RING_W = 37;
const RING_HALF = RING_W / 2;

const ARC_FROM = { x: 222, y: 400 + MARK_DY };
const ARC_TO = { x: 290, y: 400 + MARK_DY };

const SHIELD_RAW = [
  ['M', 256, 160], ['L', 320, 183], ['Q', 328, 186, 328, 195],
  ['L', 328, 253], ['Q', 328, 292, 256, 326], ['Q', 184, 292, 184, 253],
  ['L', 184, 195], ['Q', 184, 186, 192, 183], ['Z']
];
/* one vertical offset applied to every shape, so nothing drifts out of step */
const SHIELD_PATH = SHIELD_RAW.map(([cmd, ...args]) => [
  cmd,
  ...args.map((v, i) => (i % 2 === 1 ? v + MARK_DY : v))
]);

const SLOT = { x: 210, y: 221 + MARK_DY, w: 92, h: 34, r: 17, angle: -30, cx: 256, cy: 238 + MARK_DY };

/* ---------- palettes ---------- */
const METAL_ON = [[0.00, [245, 246, 248]], [0.48, [255, 255, 255]], [1.00, [201, 205, 211]]];
const METAL_OFF = [[0.00, [245, 246, 248]], [0.48, [255, 255, 255]], [1.00, [201, 205, 211]]];
const DISC = [0, 0, 0];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function gradient(ramp, t) {
  const v = clamp01(t);
  for (let i = 1; i < ramp.length; i++) {
    if (v <= ramp[i][0]) {
      const [t0, c0] = ramp[i - 1];
      const [t1, c1] = ramp[i];
      const k = t1 === t0 ? 0 : (v - t0) / (t1 - t0);
      return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k];
    }
  }
  return ramp[ramp.length - 1][1];
}

/* ---------- flatten the shield path into a polygon ---------- */
function flattenShield(segments = 26) {
  const points = [];
  let cursor = null;
  for (let i = 0; i < SHIELD_PATH.length; i++) {
    const [cmd, ...args] = SHIELD_PATH[i];
    if (cmd === 'M') {
      cursor = { x: args[0], y: args[1] };
      points.push({ ...cursor });
    } else if (cmd === 'L') {
      cursor = { x: args[0], y: args[1] };
      points.push({ ...cursor });
    } else if (cmd === 'Q') {
      const [cx, cy, x, y] = args;
      for (let s = 1; s <= segments; s++) {
        const t = s / segments;
        const mt = 1 - t;
        points.push({
          x: mt * mt * cursor.x + 2 * mt * t * cx + t * t * x,
          y: mt * mt * cursor.y + 2 * mt * t * cy + t * t * y
        });
      }
      cursor = { x, y };
    }
  }
  return points;
}

const SHIELD_POLY = flattenShield();

/* Scanline fill once at 4x the canvas, then sample it. Keeps the per-pixel cost
   to a table lookup instead of a 60-gon test 16 times per pixel. */
const MASK_SCALE = 4;
const MASK_SIZE = BOX * MASK_SCALE;
const shieldMask = new Uint8Array(MASK_SIZE * MASK_SIZE);
{
  const ys = SHIELD_POLY.map((p) => p.y);
  const yMin = Math.floor(Math.min(...ys) * MASK_SCALE);
  const yMax = Math.ceil(Math.max(...ys) * MASK_SCALE);
  for (let y = Math.max(0, yMin); y < Math.min(MASK_SIZE, yMax); y++) {
    const sy = (y + 0.5) / MASK_SCALE;
    const crossings = [];
    for (let i = 0; i < SHIELD_POLY.length; i++) {
      const a = SHIELD_POLY[i];
      const b = SHIELD_POLY[(i + 1) % SHIELD_POLY.length];
      if ((a.y <= sy && b.y > sy) || (b.y <= sy && a.y > sy)) {
        crossings.push(a.x + ((sy - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    }
    crossings.sort((m, n) => m - n);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const x0 = Math.max(0, Math.ceil(crossings[k] * MASK_SCALE - 0.5));
      const x1 = Math.min(MASK_SIZE, Math.floor(crossings[k + 1] * MASK_SCALE - 0.5));
      const row = y * MASK_SIZE;
      for (let x = x0; x <= x1; x++) shieldMask[row + x] = 1;
    }
  }
}

function inShield(px, py) {
  const mx = Math.round(px * MASK_SCALE - 0.5);
  const my = Math.round(py * MASK_SCALE - 0.5);
  if (mx < 0 || my < 0 || mx >= MASK_SIZE || my >= MASK_SIZE) return false;
  return shieldMask[my * MASK_SIZE + mx] === 1;
}

/* the slot: the rect, rotated, with its corner radius */
function inSlot(px, py) {
  const rad = (SLOT.angle * Math.PI) / 180;
  const dx = px - SLOT.cx;
  const dy = py - SLOT.cy;
  const rx = dx * Math.cos(-rad) - dy * Math.sin(-rad);
  const ry = dx * Math.sin(-rad) + dy * Math.cos(-rad);
  const halfW = SLOT.w / 2;
  const halfH = SLOT.h / 2;
  const qx = Math.min(Math.max(rx, -halfW + SLOT.r), halfW - SLOT.r);
  const qy = Math.min(Math.max(ry, -halfH + SLOT.r), halfH - SLOT.r);
  return Math.abs(rx) <= halfW && Math.abs(ry) <= halfH &&
    (rx - qx) ** 2 + (ry - qy) ** 2 <= SLOT.r * SLOT.r;
}

/* The ring.
   A plain stroked arc draws two blunt ends, and the reference clearly is not that:
   the band thins as it approaches the opening and the tips curl a little toward the
   centre, so the gap reads as a V with rounded ends rather than as a slot. */
const ARC_FROM_ANGLE = Math.atan2(ARC_FROM.y - RING_C.y, ARC_FROM.x - RING_C.x);
const ARC_TO_ANGLE = Math.atan2(ARC_TO.y - RING_C.y, ARC_TO.x - RING_C.x);
const ARC_SPAN = ((ARC_TO_ANGLE - ARC_FROM_ANGLE) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
const ARC_LENGTH_PX = ARC_SPAN * RING_R;

const TAPER_PX = 1;      /* the reference keeps full width right to the caps */
const TIP_FACTOR = 1;    /* no taper: the round cap is the whole end */
const TIP_PULL = 0;      /* and no drift; the caps sit on the circle */

const smoothstep = (t) => {
  const v = clamp01(t);
  return v * v * (3 - 2 * v);
};

function ringProfile(fromEndPx) {
  const u = Math.min(fromEndPx / TAPER_PX, 1);
  const eased = smoothstep(u);
  return {
    halfWidth: RING_HALF * (TIP_FACTOR + (1 - TIP_FACTOR) * eased),
    midRadius: RING_R - TIP_PULL * (1 - eased) * (1 - eased)
  };
}

function inRing(px, py) {
  const dx = px - RING_C.x;
  const dy = py - RING_C.y;
  const d = Math.hypot(dx, dy);

  /* where along the arc is this pixel, measured from the first tip */
  let angle = Math.atan2(dy, dx);
  let along = angle - ARC_FROM_ANGLE;
  along = ((along % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const fromEnd = along * RING_R;

  if (along <= ARC_SPAN) {
    const { halfWidth, midRadius } = ringProfile(Math.min(fromEnd, ARC_LENGTH_PX - fromEnd));
    if (Math.abs(d - midRadius) <= halfWidth) return true;
  }

  /* the rounded tips: centred on the shifted band, not on the nominal circle */
  const tip = ringProfile(0);
  const tipR = tip.halfWidth;
  for (const angle of [ARC_FROM_ANGLE, ARC_TO_ANGLE]) {
    const cx = RING_C.x + Math.cos(angle) * tip.midRadius;
    const cy = RING_C.y + Math.sin(angle) * tip.midRadius;
    if (Math.hypot(px - cx, py - cy) <= tipR) return true;
  }
  return false;
}

/* Bold variant for the 16px toolbar: at that size a faithful stroke is 1.2px and
   the mark turns to mush, so the band thickens, the opening widens and the shield
   goes solid. Only the raster is adjusted. */
const BOLD = { halfWidth: RING_HALF * 1.34, gapHalfAngle: 0.5, shield: 0.9 };

function inRingBold(px, py) {
  const dx = px - RING_C.x;
  const dy = py - RING_C.y;
  const d = Math.hypot(dx, dy);
  if (Math.abs(d - RING_R) > BOLD.halfWidth) return false;
  const angle = Math.atan2(dy, dx);
  const toBottom = Math.abs(((angle - Math.PI / 2 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  return toBottom > BOLD.gapHalfAngle;
}

/* Optical scaling for the two small sizes: 37px of stroke on a 512 canvas is
   1.2px at 16, which disappears. Only the raster is adjusted, never the SVG, and
   only below 64px. */
function optical(size) {
  if (size >= 64) return { bold: false, shield: 1, slot: true };
  if (size >= 24) return { bold: false, shield: 1.03, slot: true };
  return { bold: true, shield: BOLD.shield, slot: false };
}

/* The shield test with an optional optical scale about its own centre. */
function inShieldScaled(px, py, k) {
  if (k === 1) return inShield(px, py);
  const cx = 256;
  const cy = 243;
  return inShield(cx + (px - cx) / k, cy + (py - cy) / k);
}

function sampleAt(x, y, active, opt) {
  const px = (x + 0.5) * BOX;
  const py = (y + 0.5) * BOX;

  if (Math.hypot(px - CENTER, py - CENTER) > CENTER) return [0, 0, 0, 0];

  const ramp = active ? METAL_ON : METAL_OFF;
  const metal = gradient(ramp, ((px / BOX) + (py / BOX)) / 2);
  let r = DISC[0], g = DISC[1], b = DISC[2];

  const ring = opt.bold ? inRingBold(px, py) : inRing(px, py);
  const shield = active && inShieldScaled(px, py, opt.shield);
  /* below 24px the 98x44 slot becomes mud, so the shield reads solid there */
  const slot = shield && opt.slot && inSlot(px, py);

  if (ring || (shield && !slot)) {
    r = metal[0]; g = metal[1]; b = metal[2];
  }

  return [r, g, b, 255];
}

/* ---------- PNG ---------- */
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

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function render(size, active = true) {
  const ss = 4;
  const opt = optical(size);
  const rgba = Buffer.alloc(size * size * 4);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const x = ((px + (sx + 0.5) / ss) / size) - 0.5;
          const y = ((py + (sy + 0.5) / ss) / size) - 0.5;
          const [sr, sg, sb, sa] = sampleAt(x, y, active, opt);
          r += sr * sa; g += sg * sa; b += sb * sa; a += sa;
        }
      }
      if (a > 0) {
        const idx = (py * size + px) * 4;
        rgba[idx] = Math.round(r / a);
        rgba[idx + 1] = Math.round(g / a);
        rgba[idx + 2] = Math.round(b / a);
        rgba[idx + 3] = Math.round(a / (ss * ss));
      }
    }
  }
  return encodePng(size, size, rgba);
}

/* ---------- SVG ---------- */
const RING_D = `M ${ARC_FROM.x} ${ARC_FROM.y} A ${RING_R} ${RING_R} 0 1 1 ${ARC_TO.x} ${ARC_TO.y}`;
const SHIELD_D = SHIELD_PATH.map(([cmd, ...args]) => cmd + args.join(' ')).join(' ').replace(/ ?Z ?$/, ' Z');

function svgDocument(active) {
  const metal = active ? 'f3f4f6' : 'f5f6f8';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" role="img" aria-label="Void Ads">
  <defs>
    <linearGradient id="silver" x1="0" y1="0" x2="1" y2="1" gradientUnits="objectBoundingBox">
      <stop offset="0%" stop-color="#${metal}"/>
      <stop offset="48%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#c9cdd3"/>
    </linearGradient>
  </defs>
  <circle cx="256" cy="256" r="256" fill="#000000"/>
  <path d="${RING_D}" fill="none" stroke="url(#silver)" stroke-width="${RING_W}" stroke-linecap="round"/>
${active ? `  <path d="${SHIELD_D}" fill="url(#silver)"/>\n  <rect x="${SLOT.x}" y="${SLOT.y}" width="${SLOT.w}" height="${SLOT.h}" rx="${SLOT.r}" fill="#000000" transform="rotate(${SLOT.angle} ${SLOT.cx} ${SLOT.cy})"/>\n` : ''}</svg>
`;
}

/* ---------- run ---------- */
for (const size of [16, 32, 48, 128, 256, 512]) {
  for (const variant of ['on', 'off']) {
    const active = variant === 'on';
    const name = active ? `icon${size}.png` : `icon${size}-off.png`;
    const file = path.join(outDir, name);
    fs.writeFileSync(file, render(size, active));
    console.log(`wrote src/icons/${name} (${fs.statSync(file).size} bytes)`);
  }
}
fs.writeFileSync(path.join(outDir, 'logo.svg'), svgDocument(true));
fs.writeFileSync(path.join(outDir, 'logo-off.svg'), svgDocument(false));
console.log('wrote src/icons/logo.svg + logo-off.svg');

/* Edge Add-ons asks for a 300×300 store logo; Chrome wants 128×128 (already in the manifest).
   Both are rendered from the same artwork so the store card and the toolbar never disagree. */
const storeDir = path.join(import.meta.dirname, '..', 'store');
fs.mkdirSync(storeDir, { recursive: true });
for (const size of [300, 128]) {
  const file = path.join(storeDir, `logo-${size}.png`);
  fs.writeFileSync(file, render(size, true));
  console.log(`wrote store/logo-${size}.png (${fs.statSync(file).size} bytes)`);
}
