/** Anbindung an HTT Büro: Dateien, Dialoge und Netz kommen aus dem Rahmen (_shim.js → window.__TAURI__).
 *  Programmdaten (Datenbank, Datenblätter, Einstellungen) und Projekte liegen in HTT-Daten\dachplaner. */
const T = () => (window as any).__TAURI__;
const inv = (c: string, a?: unknown) => T().core.invoke(c, a);
export const jn = (...p: string[]) => p.filter(Boolean).map((x, i) => i ? x.replace(/^[\\/]+/, '') : x).map((x, i, a) => i < a.length - 1 ? x.replace(/[\\/]+$/, '') : x).join('\\');

let kern: string | null = null;
export async function kernPfad(): Promise<string> {
  if (kern) return kern;
  let p = '';
  try { p = (window.parent as any).cfg?.settings?.kernPfad || ''; } catch { /* eigenes Fenster */ }
  if (!p) try { p = JSON.parse(await inv('read_text', { path: jn(await T().path.homeDir(), '.htt', 'einstellungen.json') })).kernPfad || ''; } catch { /* nicht eingerichtet */ }
  if (!p) throw new Error('Der Ordner „HTT-Daten“ ist nicht eingerichtet (Einstellungen → Datensicherung).');
  return (kern = p);
}
export const datenDir = async () => jn(await kernPfad(), 'dachplaner');
export async function kernDatei(name: string): Promise<any | null> {
  try { return JSON.parse(await inv('read_text', { path: jn(await kernPfad(), name) })); } catch { return null; }
}

// ---- Ersatz für @tauri-apps/plugin-fs, -dialog, -opener, -http und api/path (siehe vite.config.ts) ----
export const BaseDirectory = { AppConfig: 'daten' } as const;
type O = { baseDir?: string; recursive?: boolean } | undefined;
const P = async (p: string, o: O) => o?.baseDir ? jn(await datenDir(), p.replace(/\//g, '\\')) : p;
export const readTextFile = async (p: string, o?: O): Promise<string> => T().fs.readTextFile(await P(p, o));
export const writeTextFile = async (p: string, d: string, o?: O): Promise<void> => T().fs.writeTextFile(await P(p, o), d);
// Die Daten kommen aus dem Rahmen: in ein eigenes Uint8Array umfüllen, sonst weist sie pdf-lib ab („Nicht angehängt“)
export const readFile = async (p: string, o?: O): Promise<Uint8Array> => new Uint8Array(await T().fs.readFile(await P(p, o)));
export const writeFile = async (p: string, d: Uint8Array, o?: O): Promise<void> => T().fs.writeFile(await P(p, o), d);
export const exists = async (p: string, o?: O): Promise<boolean> => T().fs.exists(await P(p, o));
export const mkdir = async (p: string, o?: O): Promise<void> => T().fs.mkdir(await P(p, o), { recursive: true });
export const remove = async (p: string, o?: O): Promise<void> => T().fs.remove(await P(p, o), { recursive: !!o?.recursive });
export const readDir = (p: string): Promise<{ name: string; isDirectory: boolean }[]> => T().fs.readDir(p);
export const rename = (a: string, b: string): Promise<void> => T().fs.rename(a, b);
export const copyFile = (a: string, b: string): Promise<void> => T().fs.copyFile(a, b);
export const save = (o: any): Promise<string | null> => T().dialog.save(o);
export const open = (o: any): Promise<string | string[] | null> => T().dialog.open(o);
export const ask = (m: string, o: any): Promise<boolean> => T().dialog.ask(m, o);
export const openPath = (path: string): Promise<void> => inv('open_path', { path });
export const revealItemInDir = (path: string): Promise<void> => inv('reveal_path', { path });
export const join = async (...p: string[]) => jn(...p);
export const desktopDir = (): Promise<string> => T().path.desktopDir();
export const documentDir = (): Promise<string> => T().path.documentDir();
export const appConfigDir = () => datenDir();
export const fetch = (u: string): Promise<Response> => T().http.fetch(u);
