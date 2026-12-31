/** Prüfung der Strings gegen die Grenzwerte des Wechselrichters. */
import { Mount, stringLimits, StringLimits } from './db';
import { Drawing, strings, strDef } from './drawing/model';

export interface StringCheck { limits: StringLimits | null; warnings: string[]; invName: string; mpptLabel: string }

export const MPPT_LABEL = (i: number) => String.fromCharCode(65 + i);

export function checkStrings(d: Drawing, mount: Mount): Map<string, StringCheck> {
  const out = new Map<string, StringCheck>();
  const list = strings(d).filter(s => s.kind === 'pv');
  // Strings je Wechselrichter-Eingang (parallel)
  const perInput = new Map<string, { name: string; count: number }[]>();
  for (const s of list) {
    const def = strDef(d, 'pv', s.name);
    if (!def.inv) continue;
    const k = `${def.inv}|${def.mppt ?? 0}`;
    (perInput.get(k) ?? perInput.set(k, []).get(k)!).push({ name: s.name, count: s.count });
  }
  for (const s of list) {
    const def = strDef(d, 'pv', s.name);
    const inst = d.inverters?.find(x => x.id === def.inv);
    const res: StringCheck = { limits: null, warnings: [], invName: inst?.name ?? '', mpptLabel: MPPT_LABEL(def.mppt ?? 0) };
    if (inst) {
      const mppt = Math.min(def.mppt ?? 0, inst.model.mppt - 1);
      const lim = stringLimits(inst.model, d.pvModule, mount, mppt);
      res.limits = lim;
      if (lim && s.count) {
        if (s.count < lim.min) res.warnings.push(`${s.name} hat ${s.count} Module, mindestens ${lim.min} nötig.`);
        if (s.count > lim.max) res.warnings.push(`${s.name} hat ${s.count} Module, höchstens ${lim.max} erlaubt.`);
      }
      const par = perInput.get(`${def.inv}|${def.mppt ?? 0}`) ?? [];
      if (par.length > 1) {
        if (new Set(par.map(p => p.count)).size > 1) res.warnings.push(`Am Eingang ${inst.name}-${res.mpptLabel} sind Strings unterschiedlich lang (${par.map(p => `${p.name}: ${p.count}`).join(', ')}).`);
        if (d.pvModule && lim && par.length * d.pvModule.imp > lim.imax) res.warnings.push(`Eingang ${inst.name}-${res.mpptLabel}: ${par.length} Strings parallel ergeben ${(par.length * d.pvModule.imp).toFixed(1).replace('.', ',')} A, erlaubt ${String(lim.imax).replace('.', ',')} A.`);
      } else if (d.pvModule && lim && d.pvModule.imp > lim.imax) {
        res.warnings.push(`Modulstrom ${String(d.pvModule.imp).replace('.', ',')} A ist größer als ${String(lim.imax).replace('.', ',')} A am Eingang ${res.mpptLabel}.`);
      }
      if (!lim) res.warnings.push('Für die Grenzwerte ein PV-Modul aus der Datenbank wählen.');
    }
    out.set(`pv|${s.name}`, res);
  }
  return out;
}

/** Leistung der Anlage in kWp (nur mit gewähltem PV-Modul). */
export function kwp(d: Drawing, pvCount: number): number | null {
  return d.pvModule ? (pvCount * d.pvModule.wp) / 1000 : null;
}
