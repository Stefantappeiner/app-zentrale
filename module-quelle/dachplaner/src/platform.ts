/**
 * Zugriff auf Dateien, Dialoge und Netz.
 * Im Desktop-Programm (Tauri) wird in "Dokumente\PV-Dachplaner\Projekte" gespeichert,
 * im normalen Browser (nur zum Entwickeln) im localStorage.
 */
import { Project, Settings, defaultSettings, parseProject, DocItem } from './types';
import { Database, defaultDatabase, normalizeDatabase, SheetRef, allSheets } from './db';
import { mitFirma, planListe } from './htt/buero';
import { datenDir, jn } from './htt/tauri';
import { toast } from './ui';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';

export const isTauri = '__TAURI__' in window;

const folders = new Map<string, string>(); // Projekt-ID → Ordnername

async function fs() { return import('@tauri-apps/plugin-fs'); }
async function dlg() { return import('@tauri-apps/plugin-dialog'); }
async function pth() { return import('@tauri-apps/api/path'); }

/** Projektordner: HTT-Daten\dachplaner\Projekte */
export async function defaultProjectDir(): Promise<string> {
  return jn(await datenDir(), 'Projekte');
}
/** Aktueller Projektordner (absolut). */
export async function projectRoot(): Promise<string> {
  const s = await cachedSettings();
  return s.projectDir || defaultProjectDir();
}
async function pj(...parts: string[]): Promise<string> {
  const { join } = await pth();
  return join(await projectRoot(), ...parts);
}
/** Standard-Exportordner: Desktop */
export async function exportRoot(): Promise<string> {
  const s = await cachedSettings();
  if (s.exportDir) return s.exportDir;
  const { desktopDir } = await pth();
  return desktopDir();
}
export async function pickFolder(title: string, defaultPath?: string): Promise<string | null> {
  const { open } = await dlg();
  const d = await open({ directory: true, multiple: false, defaultPath, title });
  return (d as string) || null;
}

/** Projektordner wechseln; vorhandene Projektordner werden mitverschoben. */
export async function moveProjectRoot(to: string): Promise<number> {
  const from = await projectRoot();
  const { readDir, mkdir, exists, rename, remove, copyFile } = await fs();
  const { join } = await pth();
  if (from.replace(/[\\/]+$/, '').toLowerCase() === to.replace(/[\\/]+$/, '').toLowerCase()) return 0;
  await mkdir(to, { recursive: true });
  let n = 0;
  async function copyTree(a: string, b: string) {
    await mkdir(b, { recursive: true });
    for (const e of await readDir(a)) {
      const sa = await join(a, e.name), sb = await join(b, e.name);
      if (e.isDirectory) await copyTree(sa, sb); else await copyFile(sa, sb);
    }
  }
  if (await exists(from)) for (const e of await readDir(from)) {
    if (!e.isDirectory) continue;
    const a = await join(from, e.name);
    let b = await join(to, e.name);
    if (await exists(b)) b = await join(to, `${e.name}_${Date.now().toString(36)}`);
    try { await rename(a, b); }
    catch { await copyTree(a, b); await remove(a, { recursive: true }); } // anderes Laufwerk
    n++;
  }
  return n;
}

function slug(s: string): string {
  return (s || 'Projekt').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'Projekt';
}

// ---------- Projekte ----------

export async function listProjects(): Promise<Project[]> {
  if (!isTauri) {
    return Object.keys(localStorage).filter(k => k.startsWith('pv-projekt:'))
      .map(k => parseProject(localStorage.getItem(k)!)).sort(byDate);
  }
  const { readDir, readTextFile, mkdir, exists } = await fs();
  const root = await projectRoot();
  if (!(await exists(root))) await mkdir(root, { recursive: true });
  const out: Project[] = [];
  folders.clear();
  for (const e of await readDir(root)) {
    if (!e.isDirectory) continue;
    const file = await pj(e.name, 'projekt.json');
    if (!(await exists(file))) continue;
    try {
      const p = parseProject(await readTextFile(file));
      folders.set(p.id, e.name);
      out.push(p);
    } catch (err) {
      console.warn('Projekt nicht lesbar:', file, err);
    }
  }
  await planListe(out).catch(() => {});
  return out.sort(byDate);
}

function byDate(a: Project, b: Project) { return b.updatedAt.localeCompare(a.updatedAt); }

export async function saveProject(p: Project): Promise<void> {
  p.updatedAt = new Date().toISOString();
  const text = JSON.stringify(p, null, 2);
  if (!isTauri) { localStorage.setItem('pv-projekt:' + p.id, text); return; }
  const { writeTextFile, mkdir } = await fs();
  let folder = folders.get(p.id);
  if (!folder) {
    folder = `${slug(p.name)}_${p.id.slice(0, 8)}`;
    folders.set(p.id, folder);
  }
  await mkdir(await pj(folder), { recursive: true });
  await writeTextFile(await pj(folder, 'projekt.json'), text);
  await planListe([p], true).catch(() => {});
}

export async function deleteProject(p: Project): Promise<void> {
  if (!isTauri) { localStorage.removeItem('pv-projekt:' + p.id); return; }
  const folder = folders.get(p.id);
  if (!folder) return;
  const { remove } = await fs();
  await remove(await pj(folder), { recursive: true });
  folders.delete(p.id);
  await planListe(await listProjects()).catch(() => {});
}

/** Speichert das Projekt als einzelne JSON-Datei an einem frei gewählten Ort (zum Versenden). */
export async function exportProjectJson(p: Project, sheets?: Record<string, { name: string; data: string; art?: string }>, docs?: Record<string, string>): Promise<boolean> {
  const name = `${slug(p.name)}.pvdach.json`;
  const extra: Record<string, unknown> = {};
  if (sheets && Object.keys(sheets).length) extra.datenblaetter = sheets;
  if (docs && Object.keys(docs).length) extra.dokumente = docs;
  else if (p.docs) extra.docs = { ...p.docs, items: [] }; // ohne Dateien keine Einträge mitsenden
  const text = JSON.stringify({ ...p, ...extra }, null, 2);
  if (!isTauri) { downloadText(name, text); return true; }
  const { save } = await dlg();
  const path = await save({ defaultPath: name, filters: [{ name: 'PV-Dachplaner-Projekt', extensions: ['json'] }] });
  if (!path) return false;
  const { writeTextFile } = await fs();
  await writeTextFile(path, text);
  return true;
}

/** Datenblätter aus der zuletzt importierten Projektdatei (base64), für die Übernahme in die Datenbank. */
export let lastImportSheets: Record<string, { name: string; data: string; art?: string }> | null = null;
export function takeImportSheets() { const s = lastImportSheets; lastImportSheets = null; return s; }

/** Liest eine JSON-Datei ein. Existiert die ID schon, bekommt das Projekt eine neue ID (Kopie). */
export async function importProjectJson(existing: Project[]): Promise<Project | null> {
  let text: string | null;
  if (!isTauri) text = await pickTextFileBrowser('.json');
  else {
    const { open } = await dlg();
    const path = await open({ multiple: false, directory: false, filters: [{ name: 'PV-Dachplaner-Projekt', extensions: ['json'] }] });
    if (!path) return null;
    const { readTextFile } = await fs();
    text = await readTextFile(path as string);
  }
  if (text == null) return null;
  const p = parseProject(text);
  let sheets: Record<string, { name: string; data: string; art?: string }> | undefined;
  try { sheets = JSON.parse(text).datenblaetter; } catch { /* schon oben geprüft */ }
  delete (p as any).datenblaetter;
  let docs: Record<string, string> | undefined;
  try { docs = JSON.parse(text).dokumente; } catch { /* schon geprüft */ }
  delete (p as any).dokumente;
  if (sheets && typeof sheets === 'object') lastImportSheets = sheets;
  if (existing.some(e => e.id === p.id)) {
    p.id = crypto.randomUUID();
    p.name = p.name + ' (importiert)';
  }
  await saveProject(p);
  if (docs && typeof docs === 'object') for (const [file, data] of Object.entries(docs)) await writeProjectDoc(p, file, fromB64(data)).catch(() => {});
  return p;
}

// ---------- Zusatzdokumente (im Projektordner „dokumente“) ----------

async function writeProjectDoc(p: Project, file: string, bytes: Uint8Array) {
  if (!isTauri) { try { localStorage.setItem(`pv-doc:${p.id}:${file}`, toB64(bytes)); } catch { throw new Error('Browser-Speicher voll'); } return; }
  await saveProject(p);
  const { writeFile, mkdir } = await fs();
  const dir = await pj(folders.get(p.id)!, 'dokumente');
  await mkdir(dir, { recursive: true });
  await writeFile(await pj(folders.get(p.id)!, 'dokumente', file), bytes);
}

/** Dokument ablegen; gibt den Dateinamen im Projektordner zurück. */
export async function storeProjectDoc(p: Project, bytes: Uint8Array, name: string): Promise<string> {
  const ext = (name.match(/\.([A-Za-z0-9]{2,5})$/)?.[1] ?? 'pdf').toLowerCase();
  const file = `${crypto.randomUUID().slice(0, 12)}.${ext}`;
  await writeProjectDoc(p, file, bytes);
  return file;
}

export async function readProjectDoc(p: Project, file: string): Promise<Uint8Array | null> {
  if (!isTauri) { const t = localStorage.getItem(`pv-doc:${p.id}:${file}`); return t ? fromB64(t) : null; }
  const folder = folders.get(p.id);
  if (!folder) return null;
  const { readFile, exists } = await fs();
  const path = await pj(folder, 'dokumente', file);
  if (!(await exists(path))) return null;
  return readFile(path);
}

export async function removeProjectDoc(p: Project, file: string) {
  if (!isTauri) { localStorage.removeItem(`pv-doc:${p.id}:${file}`); return; }
  const folder = folders.get(p.id);
  if (!folder) return;
  const { remove, exists } = await fs();
  const path = await pj(folder, 'dokumente', file);
  if (await exists(path)) await remove(path);
}

export async function openProjectDoc(p: Project, d: DocItem) {
  if (!isTauri) {
    const b = await readProjectDoc(p, d.file);
    if (b) window.open(URL.createObjectURL(new Blob([b as BlobPart], { type: d.kind === 'pdf' ? 'application/pdf' : 'image/*' })));
    return;
  }
  await openFile(await pj(folders.get(p.id)!, 'dokumente', d.file));
}

/** PDF- oder Bilddateien wählen (mehrere). */
export async function pickDocs(): Promise<{ name: string; bytes: Uint8Array }[]> {
  if (!isTauri) {
    return new Promise(resolve => {
      const i = document.createElement('input');
      i.type = 'file'; i.multiple = true; i.accept = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
      i.onchange = async () => resolve(await Promise.all([...(i.files ?? [])].map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
      i.click();
    });
  }
  const { open } = await dlg();
  const paths = await open({ multiple: true, directory: false, filters: [{ name: 'PDF oder Foto', extensions: ['pdf', 'jpg', 'jpeg', 'png'] }] });
  if (!paths) return [];
  const { readFile } = await fs();
  const list = Array.isArray(paths) ? paths : [paths];
  return Promise.all(list.map(async pth => ({ name: String(pth).split(/[\\/]/).pop() ?? 'Dokument', bytes: await readFile(pth as string) })));
}

// ---------- PDF ----------

/** Speichert ein PDF; Vorschlag: im Projektordner. Gibt den Pfad zurück (Browser: Dateiname). */
export async function savePdf(p: Project, fileName: string, bytes: Uint8Array): Promise<string | null> {
  return saveProjectFile(p, fileName, bytes, 'PDF', 'pdf', 'application/pdf');
}

/** Speichert eine Datei in den Exportordner (Einstellungen: mit Speichern-Fenster oder direkt). */
export async function saveProjectFile(p: Project, fileName: string, bytes: Uint8Array, filterName: string, ext: string, mime: string): Promise<string | null> {
  if (!isTauri) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
    a.download = fileName; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return fileName;
  }
  const s = await cachedSettings();
  const { join } = await pth();
  const { writeFile, mkdir } = await fs();
  const dir = await exportRoot();
  let path: string | null;
  if (s.exportMode === 'direkt') { await mkdir(dir, { recursive: true }).catch(() => {}); path = await join(dir, fileName); }
  else {
    const { save } = await dlg();
    path = await save({ defaultPath: await join(dir, fileName), filters: [{ name: filterName, extensions: [ext] }] });
  }
  if (!path) return null;
  await writeFile(path, bytes);
  await afterExport(path, false);
  return path;
}

/** Mehrere Dateien speichern: eine Datei wie oben, sonst in den Exportordner (oder Ordner wählen). */
export async function saveProjectFiles(p: Project, files: { name: string; bytes: Uint8Array; filter: string; ext: string; mime: string }[]): Promise<string | null> {
  if (files.length === 1) { const f = files[0]; return saveProjectFile(p, f.name, f.bytes, f.filter, f.ext, f.mime); }
  if (!isTauri) {
    for (const f of files) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: f.mime }));
      a.download = f.name; a.click();
      await new Promise(r => setTimeout(r, 300));
    }
    return 'Downloads';
  }
  const s = await cachedSettings();
  const { join } = await pth();
  const root = await exportRoot();
  const dir = s.exportMode === 'direkt' ? root : await pickFolder('Ordner für den Export wählen', root);
  if (!dir) return null;
  const { writeFile, mkdir } = await fs();
  await mkdir(dir, { recursive: true }).catch(() => {});
  for (const f of files) await writeFile(await join(dir, f.name), f.bytes);
  await afterExport(dir, true);
  return dir;
}

async function afterExport(path: string, isDir: boolean) {
  const s = await cachedSettings();
  if (!s.openAfterExport) return;
  try {
    const op = await import('@tauri-apps/plugin-opener');
    if (isDir) await op.openPath(path); else await op.revealItemInDir(path);
  } catch (e) { console.warn(e); }
}

export async function openFile(path: string) {
  if (!isTauri) return;
  const { openPath } = await import('@tauri-apps/plugin-opener');
  await openPath(path);
}

export function projectFileName(p: Project, suffix: string, ext: string) {
  return `${slug(p.name)}_${slug(suffix)}.${ext}`;
}

export function pdfFileName(p: Project, plannr: string) {
  return `${slug(p.name)}_${slug(plannr || 'Plan')}.pdf`;
}

// ---------- Einstellungen ----------

let settingsCache: Settings | null = null;
/** Einstellungen aus dem Zwischenspeicher (für Pfade, ohne jedes Mal die Datei zu lesen). */
export async function cachedSettings(): Promise<Settings> { return settingsCache ?? (settingsCache = await loadSettings()); }

/** Firmendaten kommen immer aus HTT Büro. */
export async function loadSettings(): Promise<Settings> { const s = await eigeneEinstellungen(); return isTauri ? mitFirma(s) : s; }

async function eigeneEinstellungen(): Promise<Settings> {
  let text: string | null = null;
  if (!isTauri) text = localStorage.getItem('pv-settings');
  else {
    const { readTextFile, exists, BaseDirectory } = await fs();
    if (await exists('settings.json', { baseDir: BaseDirectory.AppConfig }))
      text = await readTextFile('settings.json', { baseDir: BaseDirectory.AppConfig });
  }
  const def = defaultSettings();
  if (!text) return def;
  try {
    const s = JSON.parse(text);
    const pd = def.planDefaults;
    return { ...def, ...s, plankopf: { ...def.plankopf, ...(s.plankopf ?? {}) },
      planDefaults: { ...pd, ...(s.planDefaults ?? {}), text: { ...pd.text, ...(s.planDefaults?.text ?? {}) }, exportPick: { ...pd.exportPick, ...(s.planDefaults?.exportPick ?? {}) } } };
  } catch { return def; }
}

export async function saveSettings(s: Settings): Promise<void> {
  settingsCache = s;
  const text = JSON.stringify(s, null, 2);
  if (!isTauri) { localStorage.setItem('pv-settings', text); return; }
  const { writeTextFile, mkdir, BaseDirectory } = await fs();
  const { appConfigDir } = await import('@tauri-apps/api/path');
  await mkdir(await appConfigDir(), { recursive: true });
  await writeTextFile('settings.json', text, { baseDir: BaseDirectory.AppConfig });
}

// ---------- Datenbank (Wechselrichter, Module, Montage) ----------

export async function loadDatabase(): Promise<Database> {
  let text: string | null = null;
  if (!isTauri) text = localStorage.getItem('pv-datenbank');
  else {
    const { readTextFile, exists, BaseDirectory } = await fs();
    if (await exists('datenbank.json', { baseDir: BaseDirectory.AppConfig }))
      text = await readTextFile('datenbank.json', { baseDir: BaseDirectory.AppConfig });
  }
  if (!text) return defaultDatabase();
  try { return normalizeDatabase(JSON.parse(text)); } catch {
    // beschädigte Datei aufheben, bevor die Standardwerte sie überschreiben könnten
    if (isTauri) { const { writeTextFile, BaseDirectory } = await fs(); await writeTextFile(`datenbank-defekt-${Date.now()}.json`, text, { baseDir: BaseDirectory.AppConfig }); }
    toast('Die Datenbank war nicht lesbar. Sie wurde als Kopie aufgehoben, geladen sind die Standardwerte.', 'error');
    return defaultDatabase();
  }
}

export async function saveDatabase(db: Database): Promise<void> {
  const text = JSON.stringify(db, null, 2);
  if (!isTauri) { localStorage.setItem('pv-datenbank', text); return; }
  const { writeTextFile, mkdir, BaseDirectory } = await fs();
  const { appConfigDir } = await import('@tauri-apps/api/path');
  await mkdir(await appConfigDir(), { recursive: true });
  await writeTextFile('datenbank.json', text, { baseDir: BaseDirectory.AppConfig });
}

/** Datenbank speichern: als JSON oder mit Datenblättern als .pvdb (ZIP). */
export async function exportDatabase(db: Database, withSheets: boolean): Promise<boolean> {
  const json = JSON.stringify(db, null, 2);
  let bytes: Uint8Array, name: string, ext: string;
  if (withSheets) {
    const files: Record<string, Uint8Array> = { 'datenbank.json': strToU8(json) };
    for (const sh of allSheets(db)) { const b = await readSheet(sh.file); if (b) files[`datenblaetter/${sh.file}`] = b; }
    bytes = zipSync(files, { level: 0 }); name = 'pv-datenbank.pvdb'; ext = 'pvdb';
  } else { bytes = strToU8(json); name = 'pv-datenbank.json'; ext = 'json'; }
  if (!isTauri) { downloadBytes(name, bytes); return true; }
  const { save } = await dlg();
  const path = await save({ defaultPath: name, filters: [{ name: 'PhotoVolt-Datenbank', extensions: [ext] }] });
  if (!path) return false;
  const { writeFile } = await fs();
  await writeFile(path, bytes);
  return true;
}

/** Datenbank-Datei (.json oder .pvdb) einlesen; Datenblätter werden gleich hinterlegt. */
export async function importDatabase(): Promise<Database | null> {
  let bytes: Uint8Array | null;
  if (!isTauri) { const f = await pickFile('.json,.pvdb'); bytes = f ? new Uint8Array(await f.arrayBuffer()) : null; }
  else {
    const { open } = await dlg();
    const path = await open({ multiple: false, directory: false, filters: [{ name: 'PhotoVolt-Datenbank', extensions: ['pvdb', 'json'] }] });
    if (!path) return null;
    const { readFile } = await fs();
    bytes = await readFile(path as string);
  }
  if (!bytes) return null;
  let text: string;
  let sheetFiles: Record<string, Uint8Array> = {};
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const z = unzipSync(bytes);
    if (!z['datenbank.json']) throw new Error('Die Datei enthält keine Datenbank.');
    text = strFromU8(z['datenbank.json']);
    for (const [k, v] of Object.entries(z)) if (k.startsWith('datenblaetter/') && v.length) sheetFiles[k.slice(14)] = v;
  } else text = strFromU8(bytes);
  let raw: any;
  try { raw = JSON.parse(text); } catch { throw new Error('Die Datei ist kein gültiges JSON.'); }
  if (!raw || !Array.isArray(raw.wechselrichter)) throw new Error('Die Datei ist keine PhotoVolt-Datenbank.');
  const db = normalizeDatabase(raw);
  for (const [file, b] of Object.entries(sheetFiles)) await writeSheet(file, b);
  return db;
}

// ---------- Datenblätter (PDF) ----------

const SHEET_DIR = 'datenblaetter';

async function writeSheet(file: string, bytes: Uint8Array) {
  if (!isTauri) { try { localStorage.setItem('pv-sheet:' + file, toB64(bytes)); } catch { throw new Error('Browser-Speicher voll'); } return; }
  const { writeFile, mkdir, BaseDirectory } = await fs();
  await mkdir(SHEET_DIR, { baseDir: BaseDirectory.AppConfig, recursive: true });
  await writeFile(`${SHEET_DIR}/${file}`, bytes, { baseDir: BaseDirectory.AppConfig });
}

/** PDF hinterlegen, gibt den Verweis zurück. */
export async function storeSheet(bytes: Uint8Array, name: string): Promise<SheetRef> {
  const file = crypto.randomUUID().slice(0, 12) + '.pdf';
  await writeSheet(file, bytes);
  return { file, name, size: bytes.length };
}

export async function readSheet(file: string): Promise<Uint8Array | null> {
  if (!isTauri) { const t = localStorage.getItem('pv-sheet:' + file); return t ? fromB64(t) : null; }
  const { readFile, exists, BaseDirectory } = await fs();
  const path = `${SHEET_DIR}/${file}`;
  if (!(await exists(path, { baseDir: BaseDirectory.AppConfig }))) return null;
  return readFile(path, { baseDir: BaseDirectory.AppConfig });
}

export async function hasSheet(file: string): Promise<boolean> {
  if (!isTauri) return localStorage.getItem('pv-sheet:' + file) !== null;
  const { exists, BaseDirectory } = await fs();
  return exists(`${SHEET_DIR}/${file}`, { baseDir: BaseDirectory.AppConfig });
}

/** Datenblatt unter vorgegebenem Dateinamen ablegen (Import aus Projekt). */
export async function putSheet(file: string, bytes: Uint8Array) { await writeSheet(file, bytes); }

export async function removeSheet(file: string) {
  if (!isTauri) { localStorage.removeItem('pv-sheet:' + file); return; }
  const { remove, exists, BaseDirectory } = await fs();
  const path = `${SHEET_DIR}/${file}`;
  if (await exists(path, { baseDir: BaseDirectory.AppConfig })) await remove(path, { baseDir: BaseDirectory.AppConfig });
}

export async function openSheet(ref: SheetRef) {
  if (!isTauri) {
    const b = await readSheet(ref.file);
    if (b) window.open(URL.createObjectURL(new Blob([b as BlobPart], { type: 'application/pdf' })));
    return;
  }
  const { appConfigDir, join } = await import('@tauri-apps/api/path');
  await openFile(await join(await appConfigDir(), SHEET_DIR, ref.file));
}

/** PDF-Datei wählen und einlesen. */
export async function pickPdf(): Promise<{ name: string; bytes: Uint8Array } | null> {
  if (!isTauri) { const f = await pickFile('.pdf,application/pdf'); return f ? { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null; }
  const { open } = await dlg();
  const path = await open({ multiple: false, directory: false, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (!path) return null;
  const { readFile } = await fs();
  return { name: String(path).split(/[\\/]/).pop() ?? 'Datenblatt.pdf', bytes: await readFile(path as string) };
}

export function toB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Lässt ein Logo wählen und gibt es als data-URL zurück. */
export async function pickLogo(): Promise<string | null> {
  if (!isTauri) return pickDataUrlBrowser('image/png,image/jpeg,image/svg+xml');
  const { open } = await dlg();
  const path = await open({ multiple: false, filters: [{ name: 'Bild', extensions: ['png', 'jpg', 'jpeg', 'svg'] }] });
  if (!path) return null;
  const { readFile } = await fs();
  const bytes = await readFile(path as string);
  const ext = (path as string).split('.').pop()!.toLowerCase();
  const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'png' ? 'image/png' : 'image/jpeg';
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}

// ---------- Rückfragen ----------

export async function confirmDialog(message: string, title = 'Dachplaner'): Promise<boolean> {
  if (!isTauri) return window.confirm(message);
  const { ask } = await dlg();
  return ask(message, { title, kind: 'warning', okLabel: 'Ja', cancelLabel: 'Abbrechen' });
}

// ---------- Netz ----------

/** fetch über Tauri (ohne CORS-Sperre) bzw. normales fetch im Browser. */
export async function httpFetch(url: string): Promise<Response> {
  if (!isTauri) return fetch(url);
  const { fetch: tfetch } = await import('@tauri-apps/plugin-http');
  return tfetch(url);
}

// ---------- Browser-Hilfen (nur Entwicklung) ----------

function downloadText(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function downloadBytes(name: string, bytes: Uint8Array) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart]));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function pickFile(accept: string): Promise<File | null> {
  return new Promise(res => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept;
    i.onchange = () => res(i.files?.[0] ?? null);
    i.click();
  });
}

async function pickTextFileBrowser(accept: string) {
  const f = await pickFile(accept);
  return f ? f.text() : null;
}

async function pickDataUrlBrowser(accept: string): Promise<string | null> {
  const f = await pickFile(accept);
  if (!f) return null;
  return new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(f); });
}

// ---------- Sicherung ----------

/** Alles in eine ZIP-Datei: Projekte (mit Dokumenten), Datenbank, Datenblätter, Einstellungen. */
export async function backupAll(): Promise<string | null> {
  const files: Record<string, Uint8Array> = {};
  if (!isTauri) {
    for (const k of Object.keys(localStorage)) files[`browser/${k.replace(/[:/\\]/g, '_')}.txt`] = strToU8(localStorage.getItem(k) ?? '');
  } else {
    const { readDir, readFile, exists } = await fs();
    const { join, appConfigDir } = await pth();
    async function walk(dir: string, prefix: string) {
      if (!(await exists(dir))) return;
      for (const e of await readDir(dir)) {
        const p = await join(dir, e.name);
        if (e.isDirectory) await walk(p, `${prefix}${e.name}/`);
        else files[prefix + e.name] = await readFile(p);
      }
    }
    await walk(await projectRoot(), 'Projekte/');
    await walk(await appConfigDir(), 'Programmdaten/');
  }
  const d = new Date();
  const name = `PhotoVolt_Sicherung_${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.zip`;
  const zip = zipSync(files, { level: 6 });
  return saveProjectFile(null as unknown as Project, name, zip, 'ZIP-Archiv', 'zip', 'application/zip');
}

export async function openFolder(path: string) {
  if (!isTauri) return;
  const { mkdir } = await fs();
  await mkdir(path, { recursive: true }).catch(() => {});
  const { openPath } = await import('@tauri-apps/plugin-opener');
  await openPath(path);
}
