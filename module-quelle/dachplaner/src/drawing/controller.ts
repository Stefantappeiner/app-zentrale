/**
 * Zeichenwerkzeuge, Auswahl, Verschieben, Rückgängig.
 * Die Zeichnung (Drawing) ist die einzige Datenquelle; die Karten-Features werden daraus neu erzeugt.
 */
import type Map from 'ol/Map';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Collection from 'ol/Collection';
import Feature from 'ol/Feature';
import Draw, { createBox } from 'ol/interaction/Draw';
import Snap from 'ol/interaction/Snap';
import Modify from 'ol/interaction/Modify';
import PointerInteraction from 'ol/interaction/Pointer';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import type { Geometry, LineString, Polygon } from 'ol/geom';
import {
  Drawing, XY, ModuleField, Kind, uid, axes, sub, dot, add, mul, footprint, fitCount, areaAt,
  fallFromEave, moveDrawingItem, deleteDrawingItem, outputScale, lineLength, syncAreaModules,
  openingGeom, openingRing, areaAngle, toggleAssign, assignMany, allModules, hasOptimizer, setOptimizer,
} from './model';
import type { RoofType } from './model';
import { renderDrawing, drawingStyle, Ref, ItemType } from './render';

export type ToolId = 'select' | 'line' | 'area' | 'carport' | 'field' | 'pv' | 'sol' | 'opening' | 'measure' | 'assign' | 'optim';
export type EditMode = 'roof' | 'mod';

export const TOOLS: { id: ToolId; label: string; icon: string; group: string; key: string; hint: string; modes: EditMode[] }[] = [
  { id: 'select', label: 'Auswahl', icon: 'pointer', group: 'a', key: 'V', hint: 'Element anklicken · Ziehen verschiebt · Ecken ziehen ändert die Form · Entf löscht', modes: ['roof', 'mod'] },
  { id: 'area', label: 'Flügel', icon: 'roof', group: 'z', key: 'F', hint: 'Dachflügel: Umriss klicken · Doppelklick schließt · danach Traufe anklicken', modes: ['roof'] },
  { id: 'carport', label: 'Carport', icon: 'carport', group: 'z', key: 'C', hint: 'Carport / Überdachung: Umriss klicken · Doppelklick schließt · danach Traufe anklicken', modes: ['roof'] },
  { id: 'line', label: 'Linie', icon: 'line', group: 'z', key: 'L', hint: 'Dachlinie: Punkte klicken · Doppelklick beendet', modes: ['roof'] },
  { id: 'opening', label: 'Kamin', icon: 'chimney', group: 'z', key: 'K', hint: 'Kamin / Öffnung: Rechteck mit zwei Klicks', modes: ['roof'] },
  { id: 'field', label: 'Feld', icon: 'field', group: 'm', key: 'M', hint: 'Modulfeld: Rechteck auf dem Dachflügel aufziehen · Esc beendet', modes: ['mod'] },
  { id: 'pv', label: 'PV-Modul', icon: 'pv', group: 'm', key: 'P', hint: 'Klick setzt ein einzelnes PV-Modul', modes: ['mod'] },
  { id: 'sol', label: 'Solarmodul', icon: 'sol', group: 'm', key: 'S', hint: 'Klick setzt ein einzelnes Solarmodul', modes: ['mod'] },
  { id: 'measure', label: 'Messen', icon: 'measure', group: 'h', key: 'D', hint: 'Messen: Punkte klicken · Doppelklick beendet', modes: ['roof', 'mod'] },
];

export interface ControllerEvents {
  /** Zeichnung geändert (speichern, Panel neu aufbauen). */
  changed(): void;
  /** Auswahl, Werkzeug oder Modus geändert (Panel neu aufbauen). */
  ui(): void;
  /** Statusmeldung (z. B. Messergebnis). */
  status(text: string): void;
  /** Fragt Name und Neigung einer neuen Dachfläche ab. */
  askArea(defaultName: string, type: RoofType): Promise<{ name: string; slope: number } | null>;
}

const ROLE_PRIORITY: Record<string, number> = { rotHandle: 9, opening: 6, module: 5, sticker: 5, label: 5, removed: 5, line: 4, area: 2 };

export class DrawingController {
  tool: ToolId = 'select';
  /** Reiter Dach: nur Dachelemente wählbar; Reiter Module: nur Module. */
  editMode: EditMode = 'roof';
  selected: Ref | null = null;
  /** Feld, in dem gerade Module an-/abgewählt werden. */
  toggleField: string | null = null;
  /** Dachfläche, für die die Traufkante gewählt werden soll. */
  eaveArea: string | null = null;
  readonly source = new VectorSource();
  readonly layer: VectorLayer;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private preview: ModuleField | null = null;
  private draw: Draw | null = null;
  private snap: Snap;
  private modify: Modify;
  private modifyFeatures = new Collection<Feature<Geometry>>();
  private pointer: PointerInteraction;
  private dragStart: XY | null = null;
  private dragLast: XY | null = null;
  private dragSnapshot: string | null = null;
  private rotating: { id: string; center: XY } | null = null;
  /** Aktiver String im Reiter „Strings“. */
  activeString: { name: string; kind: Kind } | null = null;
  private box: { start: XY; end: XY } | null = null;

  constructor(private map: Map, public d: Drawing, private ev: ControllerEvents) {
    this.layer = new VectorLayer({ source: this.source, style: drawingStyle, updateWhileInteracting: true });
    map.addLayer(this.layer);

    this.pointer = new PointerInteraction({
      handleDownEvent: e => this.onDown(e),
      handleDragEvent: e => this.onDrag(e),
      handleUpEvent: e => this.onUp(e),
    });
    map.addInteraction(this.pointer);

    this.modify = new Modify({ features: this.modifyFeatures, pixelTolerance: 8 });
    this.modify.on('modifystart', () => { this.dragSnapshot = JSON.stringify(this.d); });
    this.modify.on('modifyend', e => this.onModified(e.features.item(0) as Feature<Geometry>));
    map.addInteraction(this.modify);

    this.snap = new Snap({ source: this.source, pixelTolerance: 10 });
    map.addInteraction(this.snap);

    this.render();
  }

  get denom() { return outputScale(this.d)?.denom ?? 50; }

  render() {
    const b = this.box;
    const box: XY[] | null = b ? [b.start, [b.end[0], b.start[1]], b.end, [b.start[0], b.end[1]], b.start] : null;
    renderDrawing(this.source, this.d, { selected: this.selected, toggleField: this.toggleField, preview: this.preview, denom: this.denom, box, paths: this.tool === 'assign', optMarks: this.tool === 'optim' });
    this.modifyFeatures.clear();
    const s = this.selected;
    if (s && this.tool === 'select' && (s.type === 'area' || s.type === 'line') && !this.isLocked(s)) {
      const f = this.source.getFeatures().find(x => x.get('role') === s.type && x.get('ref')?.id === s.id);
      if (f) this.modifyFeatures.push(f);
    }
  }

  // ---------- Änderungen und Verlauf ----------

  change(fn: () => void) {
    this.undoStack.push(JSON.stringify(this.d));
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
    fn();
    this.afterChange();
  }

  private commitSnapshot(snapshot: string) {
    this.undoStack.push(snapshot);
    this.redoStack = [];
    this.afterChange();
  }

  private afterChange() {
    if (this.selected && !this.exists(this.selected)) this.selected = null;
    this.render();
    this.ev.changed();
    this.ev.ui();
  }

  private restore(json: string) {
    const next = JSON.parse(json) as Drawing;
    Object.assign(this.d, next);
    this.toggleField = null;
    this.afterChange();
  }

  undo() { const s = this.undoStack.pop(); if (s) { this.redoStack.push(JSON.stringify(this.d)); this.restore(s); } }
  redo() { const s = this.redoStack.pop(); if (s) { this.undoStack.push(JSON.stringify(this.d)); this.restore(s); } }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  private exists(r: Ref) {
    const list = { area: this.d.areas, line: this.d.lines, opening: this.d.openings, field: this.d.fields, single: this.d.singles }[r.type];
    return list.some((x: { id: string }) => x.id === r.id);
  }

  // ---------- Auswahl ----------

  /** Seitenleiste neu aufbauen. */
  refresh() { this.ev.ui(); }

  select(r: Ref | null) {
    this.selected = r;
    if (!r || r.type !== 'field' || r.id !== this.toggleField) this.toggleField = null;
    this.render();
    this.ev.ui();
  }

  isLocked(r: Ref | null) {
    return !!r && r.type === 'area' && !!this.d.areas.find(a => a.id === r.id)?.locked;
  }

  deleteSelected() {
    const s = this.selected;
    if (!s) return;
    if (this.isLocked(s)) { this.ev.status('Dachflügel ist gesperrt – zuerst das Schloss öffnen'); return; }
    this.change(() => deleteDrawingItem(this.d, s.type, s.id));
  }

  nudge(dx: number, dy: number) {
    const s = this.selected;
    if (!s) return;
    if (this.isLocked(s)) { this.ev.status('Dachflügel ist gesperrt'); return; }
    this.change(() => moveDrawingItem(this.d, s.type, s.id, [dx, dy]));
  }

  setToggleField(id: string | null) {
    if (id && this.tool !== 'select') this.setTool('select');
    this.toggleField = id;
    this.render();
    this.ev.ui();
  }

  startEavePick(areaId: string) {
    this.setTool('select');
    this.eaveArea = areaId;
    this.selected = { type: 'area', id: areaId };
    this.render();
    this.ev.ui();
    this.ev.status('Traufkante (unterer Dachrand) der Fläche anklicken');
  }

  // ---------- Werkzeuge ----------

  setTool(t: ToolId) {
    if (this.draw) { this.map.removeInteraction(this.draw); this.draw = null; }
    this.tool = t;
    this.eaveArea = null;
    this.preview = null;
    if (t !== 'select') this.toggleField = null;
    this.ev.status('');
    if (t === 'line' || t === 'measure') this.addDraw(new Draw({ type: 'LineString', style: undefined }));
    else if (t === 'area' || t === 'carport') this.addDraw(new Draw({ type: 'Polygon' }));
    else if (t === 'opening') this.addDraw(new Draw({ type: 'Circle', geometryFunction: createBox() }));
    // Snap nach Draw einfügen, damit es zuerst greift
    this.map.removeInteraction(this.snap);
    this.map.addInteraction(this.snap);
    this.render();
    (this.map.getTargetElement() as HTMLElement).style.cursor = t === 'select' ? '' : t === 'assign' || t === 'optim' ? 'pointer' : 'crosshair';
    if (t === 'assign' || t === 'optim') this.selected = null;
    this.ev.ui();
  }

  cancel() {
    if (this.draw && this.draw.getActive()) this.draw.abortDrawing();
    if (this.eaveArea) { this.eaveArea = null; this.ev.status(''); }
    if (this.tool !== 'select') this.setTool('select');
    else this.select(null);
  }

  private addDraw(dr: Draw) {
    this.draw = dr;
    this.map.addInteraction(dr);
    if (this.tool === 'measure') {
      dr.on('drawstart', e => {
        const g = e.feature.getGeometry() as LineString;
        g.on('change', () => this.ev.status(`Länge: ${fmtM(lineLength(g.getCoordinates() as XY[]))}`));
      });
    }
    dr.on('drawend', e => this.onDrawEnd(e.feature.getGeometry()!));
  }

  private onDrawEnd(g: Geometry) {
    const t = this.tool;
    if (t === 'measure') {
      const l = lineLength((g as LineString).getCoordinates() as XY[]);
      this.ev.status(`Gemessen: ${fmtM(l)}`);
      return;
    }
    if (t === 'line') {
      const coords = (g as LineString).getCoordinates() as XY[];
      this.change(() => this.d.lines.push({ id: uid(), coords }));
      return;
    }
    if (t === 'opening') {
      let ring = (g as Polygon).getCoordinates()[0] as XY[];
      // an der Traufe des Dachflügels ausrichten, auf dem der Kamin liegt
      const geom = openingGeom(ring);
      const area = areaAt(this.d, geom.center);
      if (area) ring = openingRing({ ...geom, angle: areaAngle(area) });
      const id = uid();
      this.change(() => this.d.openings.push({ id, ring }));
      return;
    }
    if (t === 'area' || t === 'carport') {
      const ring = (g as Polygon).getCoordinates()[0] as XY[];
      if (ring.length < 4) return;
      const type: RoofType = t === 'carport' ? 'carport' : 'haus';
      const nCar = this.d.areas.filter(a => a.type === 'carport').length;
      const name = type === 'carport' ? `Carport${nCar ? ' ' + (nCar + 1) : ''}` : `Dachflügel ${String.fromCharCode(65 + (this.d.areas.filter(a => (a.type ?? 'haus') === 'haus').length % 26))}`;
      // Dialog erst nach dem Draw-Ereignis öffnen
      setTimeout(async () => {
        const v = await this.ev.askArea(name, type);
        if (!v) return;
        const id = uid();
        this.change(() => this.d.areas.push({ id, name: v.name, ring, slope: v.slope, fall: -Math.PI / 2, type, rafter: { spacing: type === 'haus' ? 80 : 100, offset: 20 } }));
        this.startEavePick(id);
      });
    }
  }

  private onModified(f: Feature<Geometry> | undefined) {
    if (!f || !this.dragSnapshot) return;
    const ref = f.get('ref') as Ref;
    const g = f.getGeometry()!;
    if (ref.type === 'area') { const a = this.d.areas.find(x => x.id === ref.id); if (a) a.ring = (g as Polygon).getCoordinates()[0] as XY[]; }
    if (ref.type === 'opening') { const o = this.d.openings.find(x => x.id === ref.id); if (o) o.ring = (g as Polygon).getCoordinates()[0] as XY[]; }
    if (ref.type === 'line') { const l = this.d.lines.find(x => x.id === ref.id); if (l) l.coords = (g as LineString).getCoordinates() as XY[]; }
    const snap = this.dragSnapshot; this.dragSnapshot = null;
    this.commitSnapshot(snap);
  }

  // ---------- Zeiger (Auswahl, Modulfeld, Einzelmodul, Traufe) ----------

  private hit(e: MapBrowserEvent<any>): { ref: Ref; key?: string; role: string } | null {
    let best: { ref: Ref; key?: string; role: string; p: number } | null = null;
    this.map.forEachFeatureAtPixel(e.pixel, f => {
      const role = f.get('role'), ref = f.get('ref') as Ref | undefined;
      if (role === 'rotHandle' && ref) { best = { ref, role, p: 99 }; return true; }
      if (!ref || ref.id === '_preview') return;
      if (this.tool === 'select') {
        const isMod = ref.type === 'field' || ref.type === 'single';
        if (this.editMode === 'roof' ? isMod : !isMod) return;
      }
      if (role === 'removed' && this.toggleField !== ref.id) return;
      const p = ROLE_PRIORITY[role] ?? 0;
      if (!best || p > best.p) best = { ref, key: f.get('key'), role, p };
    }, { layerFilter: l => l === this.layer, hitTolerance: 4 });
    return best;
  }

  private onDown(e: MapBrowserEvent<any>): boolean {
    const p = e.coordinate as XY;
    if (this.eaveArea) {
      const a = this.d.areas.find(x => x.id === this.eaveArea);
      this.eaveArea = null;
      this.ev.status('');
      if (a) this.change(() => { a.fall = fallFromEave(a.ring, p); syncAreaModules(this.d, a); });
      return true;
    }
    switch (this.tool) {
      case 'select': {
        const h = this.hit(e);
        if (this.toggleField && h && h.ref.id === this.toggleField && h.key) {
          const fd = this.d.fields.find(x => x.id === this.toggleField)!;
          const rc = h.key.split(':')[1];
          this.change(() => { fd.removed = fd.removed.includes(rc) ? fd.removed.filter(x => x !== rc) : [...fd.removed, rc]; });
          return true;
        }
        if (h && h.role === 'rotHandle') {
          const o = this.d.openings.find(x => x.id === h.ref.id);
          if (o) { this.rotating = { id: o.id, center: openingGeom(o.ring).center }; this.dragSnapshot = JSON.stringify(this.d); return true; }
        }
        if (!h) { if (this.selected) this.select(null); return false; } // leere Fläche: Karte verschieben
        if (!this.selected || this.selected.id !== h.ref.id) this.select(h.ref);
        if (this.isLocked(h.ref)) return false; // gesperrt: Ziehen verschiebt nur die Karte
        this.dragStart = this.dragLast = p;
        this.dragSnapshot = JSON.stringify(this.d);
        return true;
      }
      case 'field': {
        this.dragStart = p;
        this.preview = this.makeField(p, p);
        this.render();
        return true;
      }
      case 'pv': case 'sol': {
        this.placeSingle(p, this.tool);
        return true;
      }
      case 'optim': {
        if ((e.originalEvent as PointerEvent).shiftKey) { this.box = { start: p, end: p }; this.render(); return true; }
        const h = this.hit(e);
        if (!h || !h.key || (h.ref.type !== 'field' && h.ref.type !== 'single')) return false;
        if (!this.d.optimizer) { this.ev.status('Zuerst rechts einen Optimierer wählen'); return true; }
        const kind = h.ref.type === 'field' ? this.d.fields.find(x => x.id === h.ref.id)?.kind : this.d.singles.find(x => x.id === h.ref.id)?.kind;
        if (kind !== 'pv') { this.ev.status('Solarmodule bekommen keinen Optimierer'); return true; }
        const key = h.key;
        this.change(() => setOptimizer(this.d, [key], !hasOptimizer(this.d, key, 'pv')));
        return true;
      }
      case 'assign': {
        const as = this.activeString;
        if ((e.originalEvent as PointerEvent).shiftKey) { this.box = { start: p, end: p }; this.render(); return true; }
        const h = this.hit(e);
        if (!h || !h.key || (h.ref.type !== 'field' && h.ref.type !== 'single')) return false; // Karte verschieben
        if (!as) { this.ev.status('Zuerst rechts einen String wählen oder anlegen'); return true; }
        const fd = h.ref.type === 'field' ? this.d.fields.find(x => x.id === h.ref.id) : null;
        const sg = h.ref.type === 'single' ? this.d.singles.find(x => x.id === h.ref.id) : null;
        const kind = fd?.kind ?? sg?.kind;
        if (kind !== as.kind) { this.ev.status(as.kind === 'pv' ? 'Das ist ein Solarmodul, der String ist für PV-Module' : 'Das ist ein PV-Modul, der String ist für Solarmodule'); return true; }
        this.change(() => toggleAssign(this.d, h.key!, fd?.string ?? sg!.string, as.name));
        return true;
      }
    }
    return false;
  }

  private onDrag(e: MapBrowserEvent<any>) {
    const p = e.coordinate as XY;
    if (this.rotating) {
      const o = this.d.openings.find(x => x.id === this.rotating!.id);
      if (o) {
        const g = openingGeom(o.ring);
        let ang = Math.atan2(p[1] - g.center[1], p[0] - g.center[0]) - Math.PI / 2;
        // auf 1° runden, mit Umschalt auf 15°
        const step = (e.originalEvent as PointerEvent).shiftKey ? 15 : 1;
        ang = (Math.round((ang * 180) / Math.PI / step) * step * Math.PI) / 180;
        o.ring = openingRing({ ...g, angle: ang });
        this.render();
        this.ev.status(`Winkel ${Math.round(((ang * 180) / Math.PI + 360) % 360)}°`);
      }
      return;
    }
    if (this.box) { this.box.end = p; this.render(); return; }
    if (this.tool === 'select' && this.dragLast && this.selected) {
      moveDrawingItem(this.d, this.selected.type, this.selected.id, sub(p, this.dragLast));
      this.dragLast = p;
      this.render();
    } else if (this.tool === 'field' && this.dragStart) {
      this.preview = this.makeField(this.dragStart, p);
      this.render();
      this.ev.status(`${this.preview.cols} × ${this.preview.rows} Module`);
    }
  }

  private onUp(_e: MapBrowserEvent<any>): boolean {
    if (this.box) {
      const { start, end } = this.box;
      this.box = null;
      const x0 = Math.min(start[0], end[0]), x1 = Math.max(start[0], end[0]), y0 = Math.min(start[1], end[1]), y1 = Math.max(start[1], end[1]);
      const mods = allModules(this.d).filter(m => m.center[0] >= x0 && m.center[0] <= x1 && m.center[1] >= y0 && m.center[1] <= y1);
      if (this.tool === 'optim') {
        const pv = mods.filter(m => m.kind === 'pv');
        if (!this.d.optimizer) { this.render(); this.ev.status('Zuerst rechts einen Optimierer wählen'); return false; }
        if (pv.length) {
          const on = !pv.every(m => hasOptimizer(this.d, m.key, 'pv'));
          this.change(() => setOptimizer(this.d, pv.map(m => m.key), on));
          this.ev.status(`${pv.length} Module ${on ? 'mit' : 'ohne'} Optimierer`);
        } else this.render();
        return false;
      }
      const as = this.activeString;
      if (!as) { this.render(); this.ev.status('Zuerst rechts einen String wählen oder anlegen'); return false; }
      const ok = mods.filter(m => m.kind === as.kind && m.string !== as.name);
      if (ok.length) { this.change(() => assignMany(this.d, ok, as.name)); this.ev.status(`${ok.length} Module zu ${as.name} hinzugefügt`); }
      else this.render();
      return false;
    }
    if (this.rotating) {
      this.rotating = null;
      const snap = this.dragSnapshot; this.dragSnapshot = null;
      if (snap) this.commitSnapshot(snap);
      return false;
    }
    if (this.tool === 'select' && this.dragSnapshot && this.dragStart && this.dragLast) {
      const moved = this.dragLast !== this.dragStart;
      const snap = this.dragSnapshot;
      this.dragStart = this.dragLast = null; this.dragSnapshot = null;
      if (moved) this.commitSnapshot(snap);
    } else if (this.tool === 'field' && this.preview) {
      const fd = { ...this.preview, id: uid() };
      this.preview = null; this.dragStart = null;
      this.change(() => this.d.fields.push(fd));
      this.setTool('select');
      this.select({ type: 'field', id: fd.id });
      this.ev.status(`Modulfeld mit ${fd.cols * fd.rows} Modulen angelegt`);
    }
    return false;
  }

  /** Modulfeld zwischen zwei Punkten, ausgerichtet an der Dachfläche unter dem Startpunkt. */
  private makeField(p0: XY, p1: XY): ModuleField {
    const def = this.d.defaults;
    const area = areaAt(this.d, p0);
    const fall = area?.fall ?? -Math.PI / 2;
    const slope = area?.slope ?? 0;
    const { f, u } = axes(fall);
    const { su, sv, gu, gv } = footprint(def, slope);
    const delta = sub(p1, p0);
    const du = dot(delta, u), dv = dot(delta, f);
    const cols = fitCount(du, su, gu), rows = fitCount(dv, sv, gv);
    const w = cols * (su + gu) - gu, hgt = rows * (sv + gv) - gv;
    let origin = p0;
    if (du < 0) origin = add(origin, mul(u, -w));
    if (dv < 0) origin = add(origin, mul(f, -hgt));
    const kind = def.kind;
    return {
      id: '_preview', areaId: area?.id ?? null, kind, string: kind === 'pv' ? def.stringPv : def.stringSol,
      origin, fall, slope, cols, rows, removed: [],
      modW: def.modW, modL: def.modL, portrait: def.portrait, gap: def.gap,
    };
  }

  private placeSingle(p: XY, kind: Kind) {
    const def = this.d.defaults;
    const area = areaAt(this.d, p);
    const id = uid();
    this.change(() => this.d.singles.push({
      id, areaId: area?.id ?? null, kind, string: kind === 'pv' ? def.stringPv : def.stringSol,
      center: p, fall: area?.fall ?? -Math.PI / 2, slope: area?.slope ?? 0,
      modW: def.modW, modL: def.modL, portrait: def.portrait, gap: def.gap,
    }));
    if (!area) this.ev.status('Hinweis: außerhalb eines Dachflügels gesetzt (Neigung 0°, Fallrichtung Süd)');
  }

  /** Auswahl-Element finden. */
  find(r: Ref | null): any {
    if (!r) return null;
    const list: Record<ItemType, { id: string }[]> = { area: this.d.areas, line: this.d.lines, opening: this.d.openings, field: this.d.fields, single: this.d.singles };
    return list[r.type].find(x => x.id === r.id) ?? null;
  }

  zoomToDrawing() {
    const ext = this.source.getExtent();
    if (ext && this.source.getFeatures().length) this.map.getView().fit(ext, { padding: [60, 60, 60, 60], duration: 300 });
  }

  dispose() {
    if (this.draw) this.map.removeInteraction(this.draw);
    this.map.removeInteraction(this.pointer);
    this.map.removeInteraction(this.modify);
    this.map.removeInteraction(this.snap);
    this.map.removeLayer(this.layer);
  }
}

export function fmtM(m: number) {
  return m < 100 ? `${m.toFixed(2).replace('.', ',')} m` : `${m.toFixed(1).replace('.', ',')} m`;
}
