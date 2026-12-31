/* Anleitung: Schritt für Schritt durch HTT Büro (Seite „Anleitung“ unten in der Seitenleiste).
   Thema = {id, ic, t: Titel, u: Kurzinfo, v: was man braucht, s: [[Schritt, Text]], w: wichtig, tipp, b: [[Knopf, Ziel]]}
   Ziel = {seite: Eintrag der Seitenleiste} oder {app, a: Auftrag} oder {ein: Reiter der Einstellungen} oder {tab}
   Ändert sich ein Knopf im Programm, hier den Namen mitändern (der Test „anleitung“ prüft die Namen in „…“). */
const ANL = [
  {id: 'start', ic: '🚀', t: 'Erste Schritte', u: 'Was wo zu finden ist', v: 'Nichts, nur ein paar Minuten.', s: [
    ['Mit „Heute“ beginnen', 'HTT Büro öffnet immer mit „Heute“. Dort steht, was zu tun ist, das Dringendste oben. Der Knopf rechts in der Zeile führt gleich an die richtige Stelle.'],
    ['Firmendaten prüfen', 'Einstellungen → „Firma“. Name, Adresse, MwSt.-Nummer und IBAN gelten für alle Module und Ausdrucke.'],
    ['Im Projekt arbeiten', 'Alles zu einem Auftrag liegt unter „Projekte“: Angebot, Stunden, Material, Rechnungen, DiCo, Pläne und Fotos.'],
    ['Dem blauen Knopf folgen', 'Oben rechts im Projekt steht immer der nächste Schritt, z. B. „Rechnung …“. Unter „⋯“ findest du alles Weitere.'],
    ['Vor dem Drucken ansehen', 'Bei Plänen, DiCo, POS, Wochenplan und Prüflisten kommt zuerst die „Druckvorschau“. Dort alle Seiten ansehen, dann „Speichern“ oder „🖨 Drucken“. Ausschalten kannst du sie unter Einstellungen → „Programm“.'],
    ['Etwas suchen', 'Mit Strg+K suchst du überall: nach Kunden, Projekten, Rechnungsnummern oder Orten.']],
    b: [['Zu „Heute“', {seite: 'heute'}], ['Firmendaten öffnen', {ein: 'firma'}]]},
  {id: 'angebot', ic: '📝', t: 'Angebot bis Rechnung', u: 'Schreiben, Auftrag, Akonto, Schlussrechnung', v: 'Die Daten vom Kunden und eine Vorstellung vom Umfang.', s: [
    ['Angebot schreiben', '„Neues Angebot“ links oben. Der Assistent führt durch Kunde, Gewerke, Fragen, Positionen und Abschluss.'],
    ['Zusage eintragen', 'Im Projekt auf „Kunde hat zugesagt …“ drücken, danach auf „Auftrag erstellen“.'],
    ['Kalkulation prüfen', 'Bei den Positionen auf „📊 Kalkulation prüfen“. Dort siehst du den geplanten Gewinn und wie viel Rabatt noch geht. Bei freien Positionen Stunden und Material eintragen.'],
    ['Einplanen', 'Nach der Zusage schlägt HTT Büro aus den Angebotsstunden Tage vor. Abschnitte, Personen und Datum anpassen, dann „In den Wochenplan“. Später geht es unter „Noch einzuplanen“.'],
    ['Akonto oder Teilrechnung', 'Im Projekt auf „Rechnung …“. Ein Akonto geht nach Vorlage, Prozent oder Betrag. „Teilrechnung nach Mengen“ verrechnet, was schon fertig ist.'],
    ['Schlussrechnung', 'Wieder „Rechnung …“ und ganz unten die Schlussrechnung erstellen. Alle bisherigen Rechnungen werden von selbst abgezogen.'],
    ['Reverse Charge', 'Beim Bearbeiten lässt sich der Steuersatz je Position wählen. Gilt Reverse Charge nur für einen Teil, wähle es nur bei diesen Positionen.'],
    ['SDI-Datei erstellen', 'Unter „Rechnungen“ in der Zeile der Rechnung auf „⋯“ und dann „📤 SDI-XML“. Fehlt etwas, sagt HTT Büro genau, was.']],
    tipp: 'Was dich eine Stunde wirklich kostet, rechnest du im Katalog bei den „Arbeitsleistungen“ mit „🧮 Stundensatz berechnen“ aus.',
    w: 'Ist die SDI-Datei erstellt, lässt sich die Rechnung nicht mehr löschen. Eine Korrektur geht dann nur mit „↩ Gutschrift / Storno“.',
    b: [['Neues Angebot', {seite: 'neu'}], ['Zu den Projekten', {seite: 'projekte'}]]},
  {id: 'zahlung', ic: '💶', t: 'Zahlungen und Mahnungen', u: 'Zahlung erfassen, offene Posten', v: 'Den Kontoauszug.', s: [
    ['Offene Rechnungen ansehen', '„Rechnungen“ zeigt zuerst alles, was noch offen ist. „Überfällig“ zeigt nur, was zu spät ist.'],
    ['Zahlung eintragen', 'In der Zeile auf „💶 Zahlung“. Datum und Betrag eintragen und „Zahlung erfassen“ drücken. Ist heute alles gekommen, reicht „✓ Vollständig bezahlt (heute)“.'],
    ['Steuereinbehalt', 'Hat die Bank oder das Kondominium etwas einbehalten, vorher den „Steuereinbehalt“ auswählen. Eingetragen wird, was wirklich auf dem Konto angekommen ist.'],
    ['Mahnen', 'Bei überfälligen Rechnungen steht „Mahnen“ in der Zeile. Erinnerung, Mahnung und letzte Mahnung schlägt HTT Büro der Reihe nach vor.']],
    b: [['Offene Rechnungen', {app: 'angebote', a: {ziel: 'liste', filter: 'OP'}}]]},
  {id: 'stunden', ic: '⏱', t: 'Stunden und Material', u: 'Eintragen am PC und am Handy', v: 'Ein Projekt, zu dem die Arbeit gehört.', s: [
    ['Stunden eintragen', 'Im Projekt auf den Reiter „Stunden & Material“. Datum, Person und Stunden eintragen, dann „+ Erfassen“.'],
    ['Material vom Lager nehmen', 'Im selben Reiter weiter unten: „+ vom Fahrzeug / Magazin holen“. Das Material liegt dann auf der Baustelle dieses Projekts.'],
    ['Abschnitt angeben', 'Beim Erfassen den Abschnitt wählen, z. B. „Rohinstallation“. Dann zeigt die „📊 Nachkalkulation“, wo Zeit verloren ging.'],
    ['Regiebericht drucken', 'Im Projekt unter „⋯“ auf „🖨 Regiebericht / Stundenzettel“.'],
    ['Handy einrichten', 'Projekte → „Stunden“ → „⋯“ → „📱 Handy einrichten“. Den QR-Code mit dem Handy scannen und die Seite zum Startbildschirm hinzufügen.'],
    ['Vom Handy ins Büro', 'Am Handy unter „Senden“ die Datei in den Google-Drive-Ordner legen. HTT Büro meldet neue Einträge unter „Heute“. Den Ordner stellst du unter Einstellungen → „Handys & Magazin“ ein.']],
    tipp: 'Fehlen an einem Werktag Stunden, steht das unter „Heute“. Dort kannst du sie nachtragen oder „War frei“ drücken.',
    b: [['Stunden öffnen', {app: 'angebote', a: {ziel: 'stunden'}}], ['Handys einstellen', {ein: 'handy'}]]},
  {id: 'belege', ic: '📥', t: 'Belege einlesen', u: 'Lieferscheine und Rechnungen', v: 'Die Dateien der Lieferanten (XML, ZIP, PDF oder Excel) oder den Lieferschein auf Papier.', s: [
    ['„📥 Beleg einlesen“ öffnen', 'Im Lager oben rechts. Gehört der Beleg zu einer Baustelle, öffne ihn im Projekt unter „⋯“, dann ist das Ziel schon gewählt.'],
    ['Art wählen', '„Datei“ für XML, ZIP, PDF und Excel, auch mehrere auf einmal. „Foto“ für einen Lieferschein auf Papier. „von Hand“, wenn du selbst eintragen willst.'],
    ['Prüfen', 'In der Liste steht bei jedem Beleg, was passiert. Wo „bitte öffnen und prüfen“ steht, auf „Öffnen“ drücken und Mengen und Preise vergleichen.'],
    ['Buchen', 'Der Knopf unten bucht alles, was geprüft ist. Kommt die Rechnung nach dem Lieferschein, werden die beiden verbunden und nichts zählt doppelt.']],
    w: 'Belege vor dem 01.01.2027 kommen nur in den Einkauf. Sie ändern weder Lager noch Jahresbilanz.',
    b: [['Lager öffnen', {seite: 'lager'}], ['Einkauf ansehen', {app: 'angebote', a: {ziel: 'einkauf'}}]]},
  {id: 'inventur', ic: '🏬', t: 'Lager und Inventur', u: 'Zählen, abschließen, Bericht drucken', v: 'Zugang zum Magazin. Vorher alle Lieferscheine einlesen, die schon da sind.', s: [
    ['Inventur öffnen', 'Lager → „⋯“ → „📋 Inventur“. Der Stichtag 31.12. steht schon da. Dann „Inventur starten“.'],
    ['Zählen', 'Stimmt die Menge, abhaken. Ist sie anders, die gezählte Menge eintragen. Nichts mehr da heißt 0.'],
    ['Auf Papier oder am Handy', '„📋 Zählliste erstellen …“ druckt die Liste oder schickt sie aufs Handy, auf Wunsch nur einzelne Fächer.'],
    ['Neues ergänzen', 'Was nicht in der Liste steht, kommt mit „＋ Artikel ergänzen“ dazu, am besten gleich mit Einkaufspreis.'],
    ['Abschließen', '„Abschließen …“ zeigt alle Abweichungen. Danach stimmt der Bestand, und der Inventurbericht liegt als PDF auf dem Desktop.']],
    tipp: 'Zählst du erst im Jänner, trag einfach ein, was jetzt im Regal liegt. HTT Büro rechnet auf den 31.12. zurück. Hast du schon am 31.12. auf Papier gezählt, stell das oben in der Inventur um.',
    b: [['Inventur öffnen', {app: 'angebote', a: {ziel: 'inventur'}}]]},
  {id: 'dico', ic: '✅', t: 'DiCo erstellen', u: 'Von den Projektdaten zur Erklärung', v: 'Ein Projekt mit Kunde, Anlagenstandort und Gewerken.', s: [
    ['Entwurf vorbereiten', 'Im Projekt auf den Reiter „DiCo“ und dann „Entwurf vorbereiten“. Kunde, Standort, Gewerke und Material kommen aus dem Projekt.'],
    ['Angaben prüfen', 'In DiCo die Reiter von links nach rechts durchgehen: „Allgemein“, „Erklärung & Pflichtanlagen“ und „Materialliste“.'],
    ['Schema und Messwerte', 'Bei Elektroanlagen unter „Schaltschema“ den Stromlaufplan verbinden und unter „Messprotokoll“ die Messwerte eintragen.'],
    ['Ansehen', '„Vorschau / Druck“ zeigt die fertige Erklärung mit allen Anlagen.'],
    ['Abschließen', 'Oben den Status von „Entwurf“ auf „Abgeschlossen“ stellen. Dann ausdrucken, unterschreiben und dem Kunden geben.']],
    w: 'Eine abgeschlossene Erklärung ist gesperrt. Für eine Korrektur „Duplizieren“ verwenden, sie bekommt dann eine neue Nummer.',
    b: [['DiCo öffnen', {seite: 'dico'}], ['Zu den Projekten', {seite: 'projekte'}]]},
  {id: 'plaene', ic: '📐', t: 'Pläne und POS', u: 'Schema, Stromlaufplan, Bad, Elektro, Dach', v: 'Am besten ein Projekt. Ohne Projekt geht es über „Werkzeuge“.', s: [
    ['Plan öffnen', 'Im Projekt auf den Reiter „Pläne“ und das passende Programm wählen. Der Plan ist dann gleich mit dem Projekt verbunden.'],
    ['Hydraulikschema', 'Der „Anlagen-Assistent“ zeichnet das Schema aus deinen Angaben. Die Materialliste entsteht dabei mit.'],
    ['Elektroplan', 'Räume anlegen oder einen Grundriss unterlegen, dann „⚡ Symbole in allen Räumen setzen“. Die Stromkreise gehen mit „→ Stromlaufplan-Assistent“ weiter.'],
    ['Badplaner', 'Raum und Einrichtung zeichnen. Mit „→ Materialliste ins Angebot“ kommt alles ins Angebot.'],
    ['Dachplaner', 'Parzelle suchen, Dachflächen zeichnen und Module setzen. Unter „Ausgabe“ gibt es den Plan als PDF, und bei der Materialliste „Ans Angebot übergeben“. Im Angebot dann „📥 Materialliste aus Dachplaner“.'],
    ['Seriennummern von Modulen und Optimierern', 'Im Dachplaner auf „Optimierung“ und dann „Seriennummern …“. Fotos vom beklebten Plan, Fotos der Typenschilder oder eine Excel-Liste hineinziehen. Die Optimierer ordnet das Programm selbst zu, handgeschriebene Nummern tippst du neben dem Ausschnitt ein. Typenschilder am besten zu viert oder fünft fotografieren, der QR-Code muss ganz und scharf im Bild sein.'],
    ['Seriennummern ausgeben', 'Unter „Ausgabe“ bei „Darstellung“ schaltest du „Tigo-Nummern anzeigen“ und „Seriennummern der Module anzeigen“ ein. Die ganze Liste gibt es beim Exportieren als PDF-Seite oder Excel.'],
    ['Dachplan beim Projekt ablegen', 'Unter „Ausgabe“ auf „Exportieren“. Ist unten „Auch beim Projekt ablegen“ angehakt, kommt alles auch ins Projekt. Dort findest du es im Reiter „Dokumente“ und in der „Projekt-Mappe“. Fehlt die Verbindung, wähle das Projekt in der Zeichnung über den Stift neben dem Namen.'],
    ['POS', 'Im Projekt auf den Reiter „POS“ und „🦺 POS öffnen / anlegen“. Zum Schluss „📄 PDF erstellen (DE/IT)“.']],
    b: [['Werkzeuge öffnen', {seite: 'werkzeuge'}]]},
  {id: 'monat', ic: '📅', t: 'Monat für den Steuerberater', u: 'Unterlagen sammeln und schicken', v: 'Kontoauszug, Nexi-Auszug, Auslandsrechnungen und Belege ohne Rechnung.', s: [
    ['Assistent öffnen', '„Rechnungen“ → „📋 Steuerberater“. Am Monatsanfang erinnert dich auch „Heute“ daran.'],
    ['Dateien ablegen', 'Punkt für Punkt durchgehen und die Dateien hineinziehen. Gab es nichts, „In diesem Monat keine“ anhaken.'],
    ['Kontoauszug weiterverwenden', 'Beim Kontoauszug auf „In die Jahresbilanz“ drücken, dann werden die Buchungen gleich übernommen.'],
    ['Schicken', '„📦 Paket und Mail-Entwurf erstellen“. Das ZIP liegt auf dem Desktop, die Mail schickst du selbst ab.'],
    ['Bestätigen', 'Danach „✓ Mail ist abgeschickt“ drücken, sonst erinnert dich HTT Büro weiter.']],
    tipp: 'Kommt später noch etwas dazu, leg es im selben Monat ab. HTT Büro schickt dann nur das Neue.',
    b: [['Assistent öffnen', {app: 'angebote', a: {ziel: 'stbmonat'}}]]},
  {id: 'jahr', ic: '📊', t: 'Jahresabschluss', u: 'Alle neun Schritte', v: 'Etwas Zeit zwischen Mitte Dezember und Ende Jänner.', s: [
    ['Liste öffnen', 'Vom 15. Dezember bis Ende Jänner steht der Jahresabschluss unter „Heute“. Jeden erledigten Schritt abhaken.'],
    ['Aufräumen', 'Offene Rechnungen prüfen, Lieferscheine abgleichen und Material von fertigen Baustellen zurückbuchen.'],
    ['Inventur', 'Magazin und Fahrzeug zählen und abschließen. Mehr dazu unter „Lager und Inventur“.'],
    ['Projekte und Jahresbilanz', 'Fertige Projekte und offene DiCo-Entwürfe abschließen. Dann den letzten Kontoauszug einlesen und die MwSt. kontrollieren.'],
    ['Paket für den Steuerberater', 'Das Paket für das ganze Jahr enthält alle Rechnungen, die Eingangsbelege und den Inventurbericht.'],
    ['Sichern', '„Sicherung erstellen“ legt eine Kopie aller Daten in einen eigenen Ordner für dieses Jahr.']],
    w: 'Projekte, Angebote, Rechnungen, DiCo, POS und Pläne beginnen im neuen Jahr von selbst wieder bei 1.',
    b: [['Jahresabschluss öffnen', {tab: 'jahr'}], ['Jahresbilanz', {seite: 'jb'}]]},
  {id: 'sicherung', ic: '💾', t: 'Datensicherung', u: 'Sichern und zurückholen', v: 'Einen zweiten Ort, z. B. Google Drive oder eine USB-Festplatte.', s: [
    ['Läuft von selbst', 'HTT Büro sichert einmal am Tag alle Daten und prüft danach, ob alles da und lesbar ist. Stimmt etwas nicht, steht es rot unter „Heute“.'],
    ['Zweiten Ort einstellen', 'Einstellungen → „Datensicherung“ → „Ordner wählen …“. So sind die Daten auch bei einem defekten PC noch da.'],
    ['Zwischendurch sichern', 'Vor größeren Änderungen auf „Jetzt sichern“ drücken.'],
    ['Zurückholen', '„Sicherung zurückholen …“ und den gewünschten Tag wählen. Der jetzige Stand wird vorher gesichert, du kannst also wieder zurück.']],
    w: 'Mach einmal im Monat eine Kopie auf eine USB-Festplatte und steck sie danach ab. Was dauerhaft verbunden ist, kann ein Virus mit erwischen.',
    b: [['Datensicherung öffnen', {ein: 'sicherung'}]]}
];
let anlWahl = 'start', anlQ = '';
const anlNorm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
const anlText = x => anlNorm([x.t, x.u, x.v, x.w, x.tipp, ...x.s.flat()].filter(Boolean).join(' '));
const anlTreffer = () => { const w = anlNorm(anlQ).split(/\s+/).filter(Boolean); return ANL.filter(x => { const t = anlText(x); return w.every(y => t.includes(y)); }); };
function anlListe() {
  const L = anlTreffer(); if (L.length && !L.some(x => x.id === anlWahl)) anlWahl = L[0].id;
  $('#anlL').innerHTML = L.map(x => `<button class="anl-t${x.id === anlWahl ? ' on' : ''}" data-anl="${x.id}"><span>${x.ic}</span><span><b>${esc(x.t)}</b><span class="muted">${esc(x.u)}</span></span></button>`).join('') || '<div class="muted" style="padding:10px">Nichts gefunden. Versuch ein anderes Wort.</div>';
  const x = L.find(y => y.id === anlWahl), e = $('#anlR'); if (!x) { e.innerHTML = '<p class="muted" style="margin:0">Kein Thema passt zu dieser Suche.</p>'; return; }
  e.innerHTML = `<h2>${x.ic} ${esc(x.t)}</h2><p class="muted" style="margin:0 0 18px">Du brauchst: ${esc(x.v)}</p>
    <ol class="anl-s">${x.s.map(([t, d], i) => `<li><span class="anl-n">${i + 1}</span><div><b>${esc(t)}</b><div>${esc(d)}</div></div></li>`).join('')}</ol>
    ${x.tipp ? `<div class="anl-h tipp"><b>Tipp:</b> ${esc(x.tipp)}</div>` : ''}${x.w ? `<div class="anl-h"><b>Wichtig:</b> ${esc(x.w)}</div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px">${x.b.map((b, i) => `<button class="${i ? '' : 'primary'}" data-anlz="${i}">${esc(b[0])}</button>`).join('')}</div>`;
}
function renderAnleitung() {
  $('#tab-anleitung').innerHTML = `<div class="seitenkopf"><h1>Anleitung</h1><span class="muted">Schritt für Schritt durch HTT Büro</span></div>
    <div class="anl"><div class="karte" style="padding:8px"><input id="anlQ" type="search" placeholder="Suchen, z. B. Akonto" aria-label="Anleitung durchsuchen" value="${esc(anlQ)}"><div id="anlL"></div></div><div class="karte" id="anlR"></div></div>`;
  $('#anlQ').oninput = e => { anlQ = e.target.value; anlListe(); }; anlListe();
}
async function anlGehe(z) {
  if (z.ein) return einGehe(z.ein); if (z.seite) return seiteKlick(z.seite);
  if (z.tab) { seiteWahl = null; zeigeZentrale(); tab = z.tab; return render(); }
  return HTT_BUERO.zeige(z.app, z.a);
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-anl]'); if (t) { anlWahl = t.dataset.anl; anlListe(); window.scrollTo(0, 0); return; }
  const z = e.target.closest('[data-anlz]'); if (z) anlGehe(ANL.find(x => x.id === anlWahl).b[+z.dataset.anlz][1]);
});
