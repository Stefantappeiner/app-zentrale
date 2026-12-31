/**
 * Fotos eines beklebten Belegungsplans auswerten: Passmarken finden, Perspektive berechnen,
 * Tigo-Codes lesen und den Aufkleberfeldern zuordnen. Läuft komplett lokal (zxing-wasm).
 */
import type { ReadResult } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { parseMarker } from './marks';
import type { PhotoPrint } from '../types';

type H3 = number[]; // 3×3 zeilenweise

let ready: Promise<typeof import('zxing-wasm/reader')> | null = null;
function zx() {
  if (!ready) ready = import('zxing-wasm/reader').then(m => {
    m.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => path.endsWith('.wasm') ? wasmUrl : prefix + path } });
    return m;
  });
  return ready;
}

async function read(img: ImageData, tryHarder = true): Promise<ReadResult[]> {
  const m = await zx();
  return m.readBarcodes(img, {
    formats: ['QRCode', 'DataMatrix', 'MicroQRCode'], tryHarder, tryRotate: true, tryInvert: false, tryDownscale: true,
    maxNumberOfSymbols: 255,
  });
}

/** Alle Codes lesen: QR/DataMatrix der Optimierer und Strichcodes der Module. */
export async function readCodes(img: ImageData): Promise<ReadResult[]> {
  const m = await zx();
  return m.readBarcodes(img, { formats: ['QRCode', 'DataMatrix', 'MicroQRCode', 'Code128', 'Code39', 'Code93', 'ITF'], tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 255 });
}

/** Bilddatei (JPG, PNG oder HEIC vom iPhone) in ein Canvas laden. */
export async function loadImage(file: File): Promise<HTMLCanvasElement> {
  let blob: Blob = file;
  const heic = /\.(heic|heif)$/i.test(file.name) || /hei[cf]/i.test(file.type);
  if (heic) {
    const { heicTo } = await import('heic-to');
    blob = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.95 });
  }
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' } as ImageBitmapOptions);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close?.();
  return c;
}

const center = (r: ReadResult) => {
  const p = r.position;
  return [(p.topLeft.x + p.topRight.x + p.bottomRight.x + p.bottomLeft.x) / 4, (p.topLeft.y + p.topRight.y + p.bottomRight.y + p.bottomLeft.y) / 4];
};

/** Homographie aus Punktpaaren (src → dst), kleinste Quadrate. */
export function homography(src: number[][], dst: number[][]): H3 | null {
  if (src.length < 4) return null;
  const A: number[][] = [], b: number[] = [];
  src.forEach(([x, y], i) => {
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  });
  // Normalgleichungen
  const N = Array.from({ length: 8 }, () => Array(9).fill(0));
  for (let r = 0; r < A.length; r++) for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) N[i][j] += A[r][i] * A[r][j];
    N[i][8] += A[r][i] * b[r];
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(N[r][c]) > Math.abs(N[p][c])) p = r;
    if (Math.abs(N[p][c]) < 1e-12) return null;
    [N[c], N[p]] = [N[p], N[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = N[r][c] / N[c][c]; for (let k = c; k < 9; k++) N[r][k] -= f * N[c][k]; }
  }
  const h = N.map((row, i) => row[8] / row[i]);
  return [...h, 1];
}
export function apply(H: H3, x: number, y: number): [number, number] {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}
function invert(H: H3): H3 {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map(v => v / det);
}

export interface PhotoResult {
  file: string;
  printId: string | null;
  markers: number;
  /** Abgedeckter Bereich des Blatts in mm (x von–bis). */
  cover: [number, number] | null;
  /** gelesene Codes je Aufkleberfeld */
  codes: Map<string, string>;
  /** Felder im Bild, deren Code nicht lesbar war */
  unread: Set<string>;
  error?: string;
}

/** Ein Foto auswerten. prints: bekannte Pläne mit Passmarken (Plan-ID muss passen). */
export async function analyzePhoto(file: File, prints: PhotoPrint[], onStep?: (t: string) => void): Promise<PhotoResult> {
  const res: PhotoResult = { file: file.name, printId: null, markers: 0, cover: null, codes: new Map(), unread: new Set() };
  onStep?.('Foto laden …');
  const cv = await loadImage(file);
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  onStep?.('Codes suchen …');
  const all = await read(ctx.getImageData(0, 0, cv.width, cv.height));
  const marks = all.map(r => ({ r, m: parseMarker(r.text) })).filter(x => x.m);
  res.markers = marks.length;
  const ids = new Map<string, number>();
  for (const x of marks) ids.set(x.m!.id, (ids.get(x.m!.id) ?? 0) + 1);
  const id = [...ids.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const print = prints.find(p => p.id === id);
  if (!id) { res.error = 'Keine Passmarken gefunden. Sind die Marken oben und unten im Bild?'; return res; }
  res.printId = id;
  if (!print) { res.error = `Plan ${id} ist nicht dieser Projektstand. Bitte den aktuell exportierten Plan fotografieren.`; return res; }
  const own = marks.filter(x => x.m!.id === id);
  if (own.length < 4) { res.error = `Nur ${own.length} Passmarken erkannt, mindestens 4 nötig (je 2 oben und unten).`; return res; }
  const Hps = homography(own.map(x => center(x.r)), own.map(x => [x.m!.x, x.m!.y]));
  if (!Hps) { res.error = 'Perspektive nicht berechenbar. Bitte gerader von oben fotografieren.'; return res; }
  const Hsp = invert(Hps);
  const xs = own.map(x => x.m!.x);
  res.cover = [Math.min(...xs), Math.max(...xs)];

  // gelesene Codes dem Feld zuordnen, in dem ihre Mitte liegt
  const fieldAt = (x: number, y: number) => print.stickers.find(s => Math.abs(s.x - x) <= s.s * 0.65 && Math.abs(s.y - y) <= s.s * 0.65);
  for (const r of all) {
    if (parseMarker(r.text) || !r.text.trim()) continue;
    const [x, y] = apply(Hps, ...(center(r) as [number, number]));
    const f = fieldAt(x, y);
    if (f) res.codes.set(f.key, r.text.trim());
  }

  // Felder im Bild ohne Treffer: Ausschnitt vergrößern und erneut lesen
  const inImage = (s: PhotoPrint['stickers'][number]) => {
    if (s.x < res.cover![0] - 5 || s.x > res.cover![1] + 5) return false;
    const [px, py] = apply(Hsp, s.x, s.y);
    return px > 0 && py > 0 && px < cv.width && py < cv.height;
  };
  const todo = print.stickers.filter(s => !res.codes.has(s.key) && inImage(s));
  let i = 0;
  for (const s of todo) {
    onStep?.(`Einzelfelder prüfen … ${++i}/${todo.length}`);
    const half = s.s * 0.8;
    const q = [[s.x - half, s.y - half], [s.x + half, s.y - half], [s.x + half, s.y + half], [s.x - half, s.y + half]].map(([x, y]) => apply(Hsp, x, y));
    const x0 = Math.max(0, Math.floor(Math.min(...q.map(p => p[0])))), y0 = Math.max(0, Math.floor(Math.min(...q.map(p => p[1]))));
    const x1 = Math.min(cv.width, Math.ceil(Math.max(...q.map(p => p[0])))), y1 = Math.min(cv.height, Math.ceil(Math.max(...q.map(p => p[1]))));
    if (x1 - x0 < 8 || y1 - y0 < 8) { res.unread.add(s.key); continue; }
    const scale = Math.max(1, 360 / Math.max(x1 - x0, y1 - y0));
    const c = document.createElement('canvas');
    c.width = Math.round((x1 - x0) * scale); c.height = Math.round((y1 - y0) * scale);
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(cv, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
    const hits = (await read(g.getImageData(0, 0, c.width, c.height))).filter(r => !parseMarker(r.text) && r.text.trim());
    if (hits.length) {
      // dem Mittelpunkt des Ausschnitts am nächsten
      const best = hits.map(r => { const [cx, cy] = center(r); return { r, d: Math.hypot(cx - c.width / 2, cy - c.height / 2) }; }).sort((a, b) => a.d - b.d)[0];
      res.codes.set(s.key, best.r.text.trim());
    } else res.unread.add(s.key);
  }
  return res;
}
