/**
 * Kartendienste des Landes Südtirol (Geoportal, Lizenz CC0 / CC BY 4.0).
 * Koordinatensystem: ETRS89 / UTM 32N (EPSG:25832).
 */
import proj4 from 'proj4';
import { register } from 'ol/proj/proj4';
import { get as getProjection } from 'ol/proj';
import TileLayer from 'ol/layer/Tile';
import TileWMS from 'ol/source/TileWMS';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import GeoJSON from 'ol/format/GeoJSON';
import { bbox as bboxStrategy } from 'ol/loadingstrategy';
import { Style, Stroke, Fill, Text } from 'ol/style';
import type { FeatureLike } from 'ol/Feature';
import type Feature from 'ol/Feature';
import { httpFetch } from '../platform';

proj4.defs('EPSG:25832', '+proj=utm +zone=32 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs');
register(proj4);
export const PROJ = getProjection('EPSG:25832')!;
PROJ.setExtent([166021.44, 0, 833978.56, 9329005.18]);

/** Ungefähre Mitte Südtirols. */
export const SUEDTIROL_CENTER: [number, number] = [680000, 5165000];

const MAPPROXY = 'https://geoservices.buergernetz.bz.it/mapproxy/ows';
const CADASTRE = 'https://geoservices5.civis.bz.it/geoserver/p_bz-Cadastre/ows';
const PARCELS = 'p_bz-Cadastre:ParcelsAggregate';

export const ORTHO_LAYERS: { id: string; label: string }[] = [
  { id: 'p_bz-Orthoimagery:Aerial-2023-RGB', label: 'Orthofoto 2023 (ganz Südtirol, 20 cm)' },
  { id: 'p_bz-Orthoimagery:Aerial-2024-EtschAdige-RGB', label: 'Orthofoto 2024 Etsch (4 cm, nur Etschtal)' },
  { id: 'p_bz-Orthoimagery:Aerial-2020-RGB', label: 'Orthofoto 2020 (ganz Südtirol, 20 cm)' },
];
export const DEFAULT_ORTHO = ORTHO_LAYERS[0].id;

function wms(layer: string, format = 'image/jpeg') {
  return new TileWMS({
    url: MAPPROXY,
    params: { LAYERS: layer, FORMAT: format, VERSION: '1.3.0', TRANSPARENT: format === 'image/png' },
    projection: PROJ,
    attributions: 'Geoportal Südtirol',
  });
}

export function createBasemap() {
  return new TileLayer({ source: wms('p_bz-BaseMap:Basemap-Standard', 'image/png') });
}

export function createOrtho(layer = DEFAULT_ORTHO) {
  const l = new TileLayer({ source: wms(layer) });
  l.set('orthoLayer', layer);
  return l;
}

export function setOrthoSource(l: TileLayer<TileWMS>, layer: string) {
  l.setSource(wms(layer));
  l.set('orthoLayer', layer);
}

// ---------- Kataster (Parzellen als Vektordaten über WFS) ----------

const geojson = new GeoJSON({ dataProjection: PROJ, featureProjection: PROJ });

function wfsUrl(extra: Record<string, string>) {
  const p = new URLSearchParams({
    service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: PARCELS,
    outputFormat: 'application/json', srsName: 'EPSG:25832', ...extra,
  });
  return `${CADASTRE}?${p}`;
}

async function getFeatures(url: string): Promise<Feature[]> {
  const res = await httpFetch(url);
  if (!res.ok) throw new Error(`Kataster-Dienst antwortet mit ${res.status}`);
  return geojson.readFeatures(await res.json()) as Feature[];
}

/** Ab dieser Auflösung (m pro Pixel) werden Parzellen geladen. */
export const CADASTRE_MAX_RES = 1.2;

export function createCadastre(onError: (msg: string) => void) {
  const source = new VectorSource({ strategy: bboxStrategy });
  source.setLoader((extent, _res, _proj, success, failure) => {
    getFeatures(wfsUrl({ bbox: extent.join(',') + ',EPSG:25832', count: '4000' }))
      .then(feats => { source.addFeatures(feats); success?.(feats); })
      .catch((e: any) => {
        onError(e.message ?? String(e));
        source.removeLoadedExtent(extent);
        failure?.();
      });
  });
  const line = new Stroke({ color: '#C8372D', width: 1 });
  return new VectorLayer({
    source,
    maxResolution: CADASTRE_MAX_RES,
    style: (f: FeatureLike, res: number) => new Style({
      stroke: line,
      text: res < 0.35 ? new Text({ text: parcelLabel(f), font: '12px Inter, Segoe UI, sans-serif', fill: new Fill({ color: '#C8372D' }), overflow: false }) : undefined,
    }),
  });
}

/** Bauparzellen werden in Südtirol mit führendem Punkt geschrieben (.123). */
export function isBauparzelle(f: FeatureLike): boolean {
  const code = String(f.get('PART_COD_COMPLETE') ?? f.get('PART_CODICE') ?? '');
  const tipo = String(f.get('PART_TIPO') ?? '').toUpperCase();
  return code.startsWith('.') || tipo === 'E';
}

export function parcelNumber(f: FeatureLike): string {
  const num = String(f.get('PART_NUMERATORE') ?? '').trim();
  const den = String(f.get('PART_DENOMINATORE') ?? '').trim();
  if (num) return den && den !== '0' ? `${num}/${den}` : num;
  return String(f.get('PART_COD_COMPLETE') ?? '').replace(/^\./, '');
}

export function parcelLabel(f: FeatureLike): string {
  return `${isBauparzelle(f) ? 'Bp.' : 'Gp.'} ${parcelNumber(f)}`;
}

/**
 * Sucht Parzellen nach Katastralgemeinde und Nummer.
 * Eingabe z. B. "Bp. 123", ".123", "456/2" oder "Gp 456/2".
 */
export async function searchParcels(kg: string, nummer: string): Promise<Feature[]> {
  const raw = nummer.trim();
  let typ: 'bp' | 'gp' | null = null;
  if (/^\s*(bp|b\.p|\.)/i.test(raw)) typ = 'bp';
  else if (/^\s*(gp|g\.p)/i.test(raw)) typ = 'gp';
  const m = raw.match(/(\d+)(?:\s*\/\s*(\d+))?/);
  if (!m) throw new Error('Bitte eine Parzellennummer eingeben, z. B. „Bp. 123“ oder „456/2“.');
  const esc = (s: string) => s.replace(/'/g, "''");
  const kgq = esc(kg.trim());
  const parts = [`PART_NUMERATORE = '${m[1]}'`];
  if (kgq) parts.push(`(PART_CCAT_NOME_DE ILIKE '%${kgq}%' OR PART_CCAT_NOME_IT ILIKE '%${kgq}%')`);
  const feats = await getFeatures(wfsUrl({ CQL_FILTER: parts.join(' AND '), count: '60' }));
  return feats.filter(f => {
    if (typ === 'bp' && !isBauparzelle(f)) return false;
    if (typ === 'gp' && isBauparzelle(f)) return false;
    const den = String(f.get('PART_DENOMINATORE') ?? '').trim();
    if (m[2]) return den === m[2];
    return true;
  });
}

/** Parzelle an einem Kartenpunkt (EPSG:25832) abfragen. */
export async function parcelAt(x: number, y: number): Promise<Feature | null> {
  const feats = await getFeatures(wfsUrl({ CQL_FILTER: `INTERSECTS(PART_SHAPE, POINT(${x.toFixed(2)} ${y.toFixed(2)}))`, count: '5' }));
  return feats[0] ?? null;
}

/** Orthofoto-Ausschnitt als data-URL (JPEG) für die Übersicht im Plan. */
export async function orthoImage(ext: [number, number, number, number], width: number, height: number, layer = DEFAULT_ORTHO): Promise<string> {
  const p = new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: layer, STYLES: '', CRS: 'EPSG:25832',
    BBOX: ext.join(','), WIDTH: String(Math.round(width)), HEIGHT: String(Math.round(height)), FORMAT: 'image/jpeg',
  });
  const res = await httpFetch(`${MAPPROXY}?${p}`);
  if (!res.ok) throw new Error(`Orthofoto-Dienst antwortet mit ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  if (!type.startsWith('image/')) throw new Error('Orthofoto-Dienst liefert kein Bild');
  const bytes = new Uint8Array(await res.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type.split(';')[0]};base64,${btoa(bin)}`;
}

/** Parzellen in einem Ausschnitt (für den Planhintergrund). */
export async function parcelsInExtent(ext: [number, number, number, number]): Promise<{ rings: [number, number][][]; label: string; bp: boolean }[]> {
  const feats = await getFeatures(wfsUrl({ bbox: ext.join(',') + ',EPSG:25832', count: '3000' }));
  return feats.map(f => {
    const g = f.getGeometry() as any;
    const type = g.getType();
    const rings = type === 'Polygon' ? [g.getCoordinates()[0]] : type === 'MultiPolygon' ? g.getCoordinates().map((p: any) => p[0]) : [];
    return { rings, label: parcelLabel(f), bp: isBauparzelle(f) };
  });
}

export function kgName(f: FeatureLike): string {
  return String(f.get('PART_CCAT_NOME_DE') ?? f.get('PART_CCAT_NOME_IT') ?? '');
}

export function featureToGeoJSONGeometry(f: Feature): unknown {
  return geojson.writeGeometryObject(f.getGeometry()!);
}

export function geometryFromGeoJSON(g: unknown) {
  return geojson.readGeometry(g as any)!;
}
