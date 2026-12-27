import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const W = 1024, H = 1024;
const buf = new Uint8Array(W * H * 4);

function idx(x: number, y: number) { return (y * W + x) * 4; }
function setpx(x: number, y: number, r: number, g: number, b: number, a = 255) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = idx(x, y);
  buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = a;
}
function blend(x: number, y: number, r: number, g: number, b: number, a: number) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = idx(x, y);
  const aa = a / 255;
  buf[i] = Math.round(buf[i] * (1 - aa) + r * aa);
  buf[i + 1] = Math.round(buf[i + 1] * (1 - aa) + g * aa);
  buf[i + 2] = Math.round(buf[i + 2] * (1 - aa) + b * aa);
  buf[i + 3] = 255;
}

function crc32(data: Uint8Array): number {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let k = 0; k < 8; k++) crc = (crc & 1) ? (0xEDB88320 ^ (crc >>> 1)) : (crc >>> 1);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + 4 + data.length + 4);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcInput = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) crcInput[i] = type.charCodeAt(i);
  crcInput.set(data, 4);
  dv.setUint32(8 + data.length, crc32(crcInput));
  return out;
}

function encodePNG(): Uint8Array {
  // raw scanlines filter byte 0
  const raw = new Uint8Array(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0;
    for (let x = 0; x < W; x++) {
      const i = idx(x, y);
      const j = y * (1 + W * 4) + 1 + x * 4;
      raw[j] = buf[i]; raw[j + 1] = buf[i + 1]; raw[j + 2] = buf[i + 2]; raw[j + 3] = buf[i + 3];
    }
  }
  const idat = deflateSync(raw);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W); dv.setUint32(4, H);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = chunk("IHDR", ihdr);
  const idatChunk = chunk("IDAT", idat);
  const iendChunk = chunk("IEND", new Uint8Array(0));
  const total = sig.length + ihdrChunk.length + idatChunk.length + iendChunk.length;
  const out = new Uint8Array(total);
  let o = 0;
  out.set(sig, o); o += sig.length;
  out.set(ihdrChunk, o); o += ihdrChunk.length;
  out.set(idatChunk, o); o += idatChunk.length;
  out.set(iendChunk, o);
  return out;
}

// --- drawing helpers ---
function circle(cx: number, cy: number, r: number, color: (x: number, y: number, d: number) => [number, number, number]) {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r) {
        const [rr, gg, bb] = color(x, y, d);
        setpx(x, y, rr, gg, bb);
      }
    }
  }
}
function ellipse(cx: number, cy: number, rx: number, ry: number, color: (x: number, y: number) => [number, number, number]) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) {
        const [rr, gg, bb] = color(x, y);
        setpx(x, y, rr, gg, bb);
      }
    }
  }
}

// Sky gradient teal -> peach
for (let y = 0; y < H; y++) {
  const t = y / H;
  for (let x = 0; x < W; x++) {
    const r = Math.round(40 + t * 200);
    const g = Math.round(180 - t * 60);
    const b = Math.round(200 - t * 40);
    setpx(x, y, r, g, b);
  }
}

// Sun glow upper right
const sunX = 780, sunY = 220;
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - sunX, y - sunY);
    if (d < 260) {
      const a = Math.max(0, 1 - d / 260) * 0.6;
      const i = idx(x, y);
      buf[i] = Math.min(255, buf[i] + Math.round(255 * a));
      buf[i + 1] = Math.min(255, buf[i + 1] + Math.round(180 * a));
      buf[i + 2] = Math.min(255, buf[i + 2] + Math.round(60 * a));
    }
  }
}

// Sea
const seaTop = 640;
for (let y = seaTop; y < H; y++) {
  const t = (y - seaTop) / (H - seaTop);
  for (let x = 0; x < W; x++) {
    const r = Math.round(30 + t * 10);
    const g = Math.round(170 - t * 30);
    const b = Math.round(190 - t * 20);
    setpx(x, y, r, g, b);
  }
}
// foam waves
for (let i = 0; i < 8; i++) {
  const wy = seaTop + i * 40 + 10;
  for (let x = 0; x < W; x++) {
    if (Math.sin(x * 0.05 + i) > 0.6) {
      setpx(x, wy, 255, 255, 255);
      setpx(x, wy + 1, 230, 245, 255);
    }
  }
}

// Lighthouse (tiny, right side) red-white stripes
const lhX = 820, lhY = 520;
const lhW = 60, lhH = 260;
for (let y = 0; y < lhH; y++) {
  for (let x = 0; x < lhW; x++) {
    const stripe = Math.floor(y / 24) % 2 === 0;
    const r = stripe ? 220 : 245;
    const g = stripe ? 40 : 245;
    const b = stripe ? 40 : 245;
    setpx(lhX + x, lhY + y, r, g, b);
  }
}
// lamp top
circle(lhX + lhW / 2, lhY - 10, 26, () => [255, 200, 80]);
// lamp glow
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - (lhX + lhW / 2), y - (lhY - 10));
    if (d < 180) {
      const a = Math.max(0, 1 - d / 180) * 0.35;
      const i = idx(x, y);
      buf[i] = Math.min(255, buf[i] + Math.round(255 * a));
      buf[i + 1] = Math.min(255, buf[i + 1] + Math.round(140 * a));
    }
  }
}
// roof
for (let y = 0; y < 30; y++) {
  for (let x = -30 + y; x <= 30 - y; x++) {
    setpx(lhX + lhW / 2 + x, lhY - 36 + y, 60, 40, 40);
  }
}

// boats (sleepy) small
for (let b = 0; b < 3; b++) {
  const bx = 200 + b * 180, by = 720 + b * 20;
  // hull
  for (let x = -30; x <= 30; x++) {
    setpx(bx + x, by, 200, 120, 80);
    setpx(bx + x, by + 1, 180, 100, 60);
  }
  // mast
  for (let y = 0; y < 24; y++) setpx(bx, by - y, 90, 60, 40);
  // sail
  for (let y = 0; y < 20; y++) for (let x = 0; x < 14; x++) setpx(bx + 1 + x, by - 22 + y, 250, 240, 220);
  // zzz bubbles
  setpx(bx + 20, by - 30, 255, 255, 255);
}

// Penguin hero center
const pcx = 512, pcy = 620;
// body (black with shading)
ellipse(pcx, pcy, 230, 290, (x, y) => {
  const shade = 0.7 + 0.3 * (1 - (y - (pcy - 290)) / (2 * 290));
  const v = Math.round(20 + 40 * shade);
  return [v, v, v + 10];
});
// belly white
ellipse(pcx, pcy + 40, 150, 200, (x, y) => {
  const shade = 0.85 + 0.15 * Math.sin((x - pcx) * 0.02);
  const v = Math.round(230 * shade);
  return [v, v, v];
});
// head
circle(pcx, pcy - 230, 150, (x, y, d) => {
  const shade = 0.6 + 0.4 * (1 - d / 150);
  const v = Math.round(18 * shade);
  return [v, v, v + 8];
});
// face white patch
ellipse(pcx, pcy - 220, 95, 110, () => [245, 245, 240]);
// eyes
circle(pcx - 40, pcy - 235, 26, () => [255, 255, 255]);
circle(pcx + 40, pcy - 235, 26, () => [255, 255, 255]);
circle(pcx - 40, pcy - 230, 14, () => [40, 30, 20]);
circle(pcx + 40, pcy - 230, 14, () => [40, 30, 20]);
// highlights
circle(pcx - 34, pcy - 240, 5, () => [255, 255, 255]);
circle(pcx + 46, pcy - 240, 5, () => [255, 255, 255]);
// brow tufts for expression
circle(pcx - 70, pcy - 275, 18, () => [25, 25, 30]);
circle(pcx + 70, pcy - 275, 18, () => [25, 25, 30]);
// beak orange
ellipse(pcx, pcy - 195, 34, 20, () => [255, 150, 50]);
ellipse(pcx, pcy - 190, 28, 12, () => [230, 120, 40]);
// feet
ellipse(pcx - 80, pcy + 280, 60, 24, () => [255, 170, 60]);
ellipse(pcx + 80, pcy + 280, 60, 24, () => [255, 170, 60]);
// flippers
ellipse(pcx - 230, pcy + 20, 40, 130, (x, y) => [15, 15, 20]);
ellipse(pcx + 230, pcy + 20, 40, 130, (x, y) => [15, 15, 20]);
// scarf coral
for (let i = 0; i < 12; i++) {
  ellipse(pcx, pcy - 120 + i * 4, 160 - i * 2, 6, () => [255, 110, 90]);
}
// thermos in flipper area (coral-red) near body
circle(pcx + 200, pcy + 60, 34, () => [220, 60, 60]);
circle(pcx + 200, pcy + 60, 28, () => [255, 90, 80]);
// contact shadow under penguin
for (let y = pcy + 300; y < pcy + 330; y++) {
  for (let x = pcx - 200; x <= pcx + 200; x++) {
    const d = Math.abs(x - pcx) / 200;
    const a = Math.max(0, 1 - d) * (1 - (y - (pcy + 300)) / 30) * 0.35;
    if (a > 0) blend(x, y, 40, 30, 30, Math.round(a * 255));
  }
}

// force alpha 255 everywhere
for (let i = 0; i < buf.length; i += 4) buf[i + 3] = 255;

mkdirSync("/output", { recursive: true });
writeFileSync("/output/entry.png", encodePNG());
console.log("done");
