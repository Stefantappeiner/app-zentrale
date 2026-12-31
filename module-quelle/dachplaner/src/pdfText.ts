/** PDF lesen (pdf.js): Textzeilen und Seitenbilder für die Vorschau. */
import * as pdfjs from 'pdfjs-dist';
import { buildLines, TextItem } from './datasheet';
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker';

// Worker als eigene .js-Datei (sicher im Desktop-Programm), einmal für alle Dokumente
pdfjs.GlobalWorkerOptions.workerPort = new PdfWorker();

export async function openPdf(bytes: Uint8Array) {
  // pdf.js übernimmt den Puffer, daher eine Kopie
  return pdfjs.getDocument({ data: bytes.slice() }).promise;
}

/** Textzeilen aller Seiten (siehe buildLines). */
export async function pdfLines(doc: Awaited<ReturnType<typeof openPdf>>, maxPages = 8): Promise<string[]> {
  const pages: TextItem[][] = [];
  for (let p = 1; p <= Math.min(doc.numPages, maxPages); p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    pages.push((tc.items as any[]).filter(it => it.str && it.str.trim())
      .map(it => ({ x: it.transform[4], y: it.transform[5], s: it.str, h: Math.abs(it.transform[3]) || 8 })));
  }
  return buildLines(pages);
}

/** Seiten als Bilder (data-URL) für die Vorschau. */
export async function pdfPreviews(doc: Awaited<ReturnType<typeof openPdf>>, maxPages = 3, width = 760): Promise<string[]> {
  const out: string[] = [];
  for (let p = 1; p <= Math.min(doc.numPages, maxPages); p++) {
    const page = await doc.getPage(p);
    const vp0 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: width / vp0.width });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp }).promise;
    out.push(c.toDataURL('image/jpeg', 0.85));
  }
  return out;
}
