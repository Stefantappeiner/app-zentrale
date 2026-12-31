/** Materialliste als XML; Zeilen aufgebaut wie die Artikelzeilen der Würth-Rechnung (DettaglioLinee). */
import type { MaterialResult } from '../material';
import type { Project, Settings } from '../types';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const UNIT: Record<string, string> = { Stk: 'PZ', m: 'MT', Paar: 'PA' };

export function buildMaterialXml(project: Project, settings: Settings, mat: MaterialResult, info: { kwp: number | null; datum: string; plannr: string }): string {
  const t = (tag: string, v: string | number | null | undefined, ind: string) => v === null || v === undefined || v === '' ? '' : `${ind}<${tag}>${esc(String(v))}</${tag}>\n`;
  // Datum TT.MM.JJJJ → JJJJ-MM-TT
  const m = info.datum.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  const iso = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : new Date().toISOString().slice(0, 10);
  let x = '<?xml version="1.0" encoding="UTF-8"?>\n<MaterialListe versione="1.0">\n  <Intestazione>\n';
  x += t('Mittente', settings.firma, '    ');
  x += '    <Progetto>\n';
  x += t('Nome', project.name, '      ');
  x += t('Committente', project.bauherr, '      ');
  x += t('Comune', project.gemeinde, '      ');
  x += t('Particella', project.parzelle, '      ');
  x += t('NumeroPiano', info.plannr, '      ');
  x += t('Data', iso, '      ');
  x += t('PotenzaKWp', info.kwp === null ? null : info.kwp.toFixed(2), '      ');
  x += '    </Progetto>\n  </Intestazione>\n';
  mat.rows.forEach((r, i) => {
    x += '  <DettaglioLinee>\n';
    x += t('NumeroLinea', i + 1, '    ');
    if (r.artnr) x += `    <CodiceArticolo>\n${t('CodiceTipo', r.hersteller || 'Artikel', '      ')}${t('CodiceValore', r.artnr, '      ')}    </CodiceArticolo>\n`;
    x += t('Produttore', r.hersteller, '    ');
    x += t('Descrizione', r.name, '    ');
    x += t('Quantita', r.menge.toFixed(2), '    ');
    x += t('UnitaMisura', UNIT[r.einheit] ?? r.einheit.toUpperCase(), '    ');
    x += t('Nota', r.hinweis, '    ');
    x += '  </DettaglioLinee>\n';
  });
  x += '</MaterialListe>\n';
  return x;
}
