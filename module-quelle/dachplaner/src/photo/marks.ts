/**
 * Passmarken für das Einlesen der Tigo-Codes per Foto.
 * Das Blatt wird in senkrechte Streifen (Fotozonen) geteilt; an jeder Streifengrenze sitzt oben und unten
 * im Blattrand ein kleiner QR-Code „PV|<Plan-ID>|<x>|<y>“ mit seiner Lage in mm. Jedes Foto zeigt so
 * mindestens vier Marken, daraus wird die Perspektive berechnet.
 */
import qrcode from 'qrcode-generator';

export const MARK_MM = 11;

/** Kamera: lange und kurze Bildseite in Pixel, mit ca. 15 % Reserve fürs Ausrichten. */
export const CAMERA = { 24: [5712 * 0.85, 4284 * 0.85], 48: [8064 * 0.85, 6048 * 0.85] } as const;
/** Mindestens so viele Bildpunkte je mm, damit ein Tigo-Code (ca. 1 cm) lesbar ist. */
export const MIN_PX_MM = 9;

export interface Zone { x0: number; x1: number }

/** Anzahl und Lage der Fotozonen für ein Blatt W × H mm. */
export function photoZones(W: number, H: number, mp: 24 | 48 = 24): { zones: Zone[]; pxmm: number } {
  const [L, S] = CAMERA[mp];
  const OV = 30; // Überlappung der Streifen in mm
  const opts = Array.from({ length: 6 }, (_, k) => {
    const n = k + 1;
    const w = W / n + (n > 1 ? OV : 0);
    const pxmm = Math.max(Math.min(L / H, S / w), Math.min(S / H, L / w));
    const zones = Array.from({ length: n }, (_, i) => ({ x0: Math.max(0, (W * i) / n - (i ? OV / 2 : 0)), x1: Math.min(W, (W * (i + 1)) / n + (i < n - 1 ? OV / 2 : 0)) }));
    return { zones, pxmm };
  });
  // erste Teilung, die reicht; sonst die kleinste, die fast das Maximum erreicht (Blatthöhe begrenzt)
  const max = Math.max(...opts.map(o => o.pxmm));
  return opts.find(o => o.pxmm >= MIN_PX_MM) ?? opts.find(o => o.pxmm >= max * 0.98)!;
}

/** Mittelpunkte der Passmarken (mm): oben und unten an jeder Zonengrenze und an den Blatträndern. */
export function markerPositions(W: number, H: number, zones: Zone[], top: number): [number, number][] {
  const xs = [MARK_MM / 2 + 4, ...zones.slice(1).map((_, i) => (W * (i + 1)) / zones.length), W - MARK_MM / 2 - 4];
  const yT = top / 2, yB = H - top / 2;
  return xs.flatMap(x => [[x, yT], [x, yB]] as [number, number][]);
}

/** QR-Code als SVG-Rechtecke (mm), mit weißem Rand. */
export function qrSvg(text: string, cx: number, cy: number, size = MARK_MM) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  const quiet = 1.5;
  const c = size / (n + 2 * quiet);
  const x0 = cx - size / 2, y0 = cy - size / 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) d += `M${(x0 + (k + quiet) * c).toFixed(3)} ${(y0 + (r + quiet) * c).toFixed(3)}h${c.toFixed(3)}v${c.toFixed(3)}h-${c.toFixed(3)}z`;
  return `<rect x="${x0.toFixed(2)}" y="${y0.toFixed(2)}" width="${size}" height="${size}" fill="#FFFFFF"/><path d="${d}" fill="#000000"/>`;
}

/** Kurze Plan-ID aus Blattgröße und Lage der Aufkleberfelder. */
export function photoIdOf(W: number, H: number, stickers: { key: string; x: number; y: number }[]) {
  const s = `${W}x${H}|` + stickers.map(t => `${t.key}:${t.x.toFixed(1)},${t.y.toFixed(1)}`).join(';');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36).slice(0, 6).toUpperCase();
}

export const markerText = (id: string, x: number, y: number) => `PV|${id}|${Math.round(x)}|${Math.round(y)}`;
export function parseMarker(t: string): { id: string; x: number; y: number } | null {
  const m = /^PV\|([A-Z0-9]+)\|(\d+)\|(\d+)$/.exec(t.trim());
  return m ? { id: m[1], x: +m[2], y: +m[3] } : null;
}
