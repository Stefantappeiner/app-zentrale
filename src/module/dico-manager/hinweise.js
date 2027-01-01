/* Hinweise für den Betreiber: Textbausteine je Gewerk (Deutsch/Italienisch), werden als eigene Anlage zur Erklärung gedruckt.
   Eintrag = {id, g: Gewerk, t: Kurzname im Editor, wann: Hilfe im Editor, p: Suchwörter für „passt“, de, it}
   Beim Anhaken wird der Text in die Erklärung kopiert. Spätere Änderungen hier ändern alte Erklärungen nicht. */
const HINW = [
  {id: 'fi', g: 'a', t: 'FI mit Prüftaste testen', wann: 'Jede Elektroanlage mit FI', p: /\bfi\b|fehlerstrom|differenzial|rcbo|steckdose|elektroinstall/i,
    de: '<b>FI-Schutzschalter:</b> Prüftaste „T“ regelmäßig drücken, in den Abständen laut Hersteller, mindestens alle 6 Monate. Der Schalter muss sofort auslösen. Tut er das nicht, eine Fachfirma rufen.',
    it: '<b>Interruttore differenziale:</b> premere regolarmente il tasto di prova «T», con la frequenza indicata dal fabbricante e almeno ogni 6 mesi. L\'interruttore deve scattare subito. In caso contrario chiamare un\'impresa abilitata.'},
  {id: 'autotest', g: 'a', t: 'PV: Autotest einmal im Jahr', wann: 'PV oder Speicher mit Schnittstellenschutz im Wechselrichter (bis 11,08 kW)', p: /photovolt|fotovolt|\bpv\b|wechselrichter|inverter/i,
    de: '<b>PV-Anlage, Schnittstellenschutz:</b> Den Autotest des Wechselrichters einmal im Jahr durchführen und das Ergebnis mit Datum in einem Register aufbewahren (Auskunft des CEI zur CEI 0-21). Das Ergebnis muss nicht an den Netzbetreiber geschickt werden.',
    it: '<b>Impianto fotovoltaico, protezione di interfaccia:</b> eseguire l\'autotest dell\'inverter una volta all\'anno e conservare l\'esito con la data in un registro (chiarimento CEI sulla norma CEI 0-21). L\'esito non va inviato al distributore.'},
  {id: 'spi5', g: 'a', t: 'PV: Schutzrelais alle 5 Jahre prüfen', wann: 'PV über 11,08 kW mit externem Schutzrelais (SPI)', p: /\bspi\b|schnittstellenschutz|protezione di interfaccia/i,
    de: '<b>PV-Anlage, externes Schutzrelais (SPI):</b> Alle 5 Jahre durch eine Fachfirma mit Prüfkoffer prüfen lassen. Das Ergebnis geht an den Netzbetreiber.',
    it: '<b>Impianto fotovoltaico, relè di interfaccia esterno (SPI):</b> far eseguire ogni 5 anni la verifica con cassetta prova relè da un\'impresa qualificata. L\'esito va inviato al distributore.'},
  {id: 'pvdc', g: 'a', t: 'PV: Spannung bei Tageslicht', wann: 'Jede PV-Anlage', p: /photovolt|fotovolt|\bpv\b|solarmodul/i,
    de: '<b>PV-Module:</b> Module und Gleichstromleitungen stehen bei Tageslicht immer unter Spannung, auch wenn der Wechselrichter ausgeschaltet ist. Stecker nicht trennen, beschädigte Teile nicht berühren. Arbeiten nur durch eine Fachfirma.',
    it: '<b>Moduli fotovoltaici:</b> di giorno i moduli e i cavi in corrente continua sono sempre in tensione, anche con inverter spento. Non scollegare i connettori e non toccare parti danneggiate. Interventi solo da parte di imprese abilitate.'},
  {id: 'spd', g: 'a', t: 'Überspannungsschutz kontrollieren', wann: 'Wenn ein SPD eingebaut ist', p: /überspannung|\bspd\b|scaricator/i,
    de: '<b>Überspannungsschutz:</b> Die Anzeige im Verteiler regelmäßig und nach jedem Gewitter kontrollieren. Zeigt sie einen Defekt (meist rot), das Gerät tauschen lassen.',
    it: '<b>Scaricatore di sovratensione:</b> controllare la segnalazione nel quadro regolarmente e dopo ogni temporale. Se indica un guasto (di solito rosso), far sostituire il dispositivo.'},
  {id: 'wartung', g: 'c', t: 'Heizung: Wartung und Anlagenbuch', wann: 'Jede Heizungs- oder Klimaanlage', p: /heizung|kessel|wärmepumpe|therme|klima/i,
    de: '<b>Heizungsanlage:</b> Wartung und Kontrollen in den Abständen laut Hersteller und geltenden Vorschriften durch eine befähigte Firma durchführen lassen. Das Anlagenbuch (libretto di impianto) aufbewahren und nachführen lassen.',
    it: '<b>Impianto termico:</b> far eseguire manutenzione e controlli da un\'impresa abilitata, con la frequenza indicata dal fabbricante e dalle norme vigenti. Conservare il libretto di impianto e farlo aggiornare.'},
  {id: 'druck', g: 'c', t: 'Anlagendruck und Nachfüllen', wann: 'Warmwasser-Heizungen', p: /heizung|kessel|fußbodenheiz|wärmepumpe/i,
    de: '<b>Anlagendruck:</b> Den Druck am Manometer regelmäßig ablesen. Fällt er immer wieder ab, nicht ständig nachfüllen, sondern die Ursache suchen lassen. Nachfüllwasser bringt Kalk und Sauerstoff in die Anlage.',
    it: '<b>Pressione dell\'impianto:</b> controllare regolarmente il manometro. Se la pressione cala ripetutamente, non continuare a rabboccare ma far cercare la causa. L\'acqua di rabbocco porta calcare e ossigeno nell\'impianto.'},
  {id: 'sicher', g: 'c', t: 'Sicherheitseinrichtungen nicht verändern', wann: 'Jede Anlage mit Wärmeerzeuger', p: /kessel|therme|wärmeerzeuger|sicherheitsventil/i,
    de: '<b>Sicherheitseinrichtungen:</b> Den Ablauf des Sicherheitsventils nie verschließen. Löst der Sicherheitsbegrenzer wiederholt aus, nicht einfach entriegeln, sondern eine Fachfirma rufen.',
    it: '<b>Dispositivi di sicurezza:</b> non chiudere mai lo scarico della valvola di sicurezza. Se il termostato di blocco interviene più volte, non limitarsi a riarmarlo ma chiamare un\'impresa abilitata.'},
  {id: 'r290', g: 'c', t: 'Wärmepumpe mit R290: Schutzbereich', wann: 'Wärmepumpe mit brennbarem Kältemittel', p: /r\s?290|propan/i,
    de: '<b>Wärmepumpe mit R290 (Propan):</b> Den Schutzbereich um das Gerät laut Hersteller frei halten: keine Zündquellen, keine Steckdosen, keine neuen Öffnungen oder Schächte. Das Gerät nicht verbauen oder abdecken.',
    it: '<b>Pompa di calore con R290 (propano):</b> mantenere libera la zona di sicurezza attorno all\'apparecchio indicata dal fabbricante: nessuna fonte di innesco, nessuna presa elettrica, nessuna nuova apertura o pozzetto. Non racchiudere né coprire l\'apparecchio.'},
  {id: 'holz', g: 'c', t: 'Holz/Pellet: Kamin und Zuluft', wann: 'Öfen und Kessel mit Holz oder Pellets', p: /pellet|holz|hackgut|kamin|ofen/i,
    de: '<b>Feuerstätte für Holz oder Pellets:</b> Gerät, Rauchrohr und Kamin regelmäßig reinigen und kontrollieren lassen. Die Öffnung für die Verbrennungsluft nie verschließen. Brennbare Gegenstände im angegebenen Abstand halten.',
    it: '<b>Apparecchio a legna o pellet:</b> far pulire e controllare regolarmente apparecchio, canale da fumo e camino. Non chiudere mai la presa d\'aria comburente. Tenere i materiali combustibili alla distanza indicata.'},
  {id: 'stagn', g: 'd', t: 'Trinkwasser nach längerer Abwesenheit', wann: 'Jede Trinkwasseranlage', p: /wasser|sanitär|\bbad\b|dusche/i,
    de: '<b>Trinkwasser:</b> Nach mehreren Tagen Abwesenheit alle Hähne und Duschen einige Minuten laufen lassen, zuerst kalt, dann warm, und dabei den Sprühnebel nicht einatmen.',
    it: '<b>Acqua potabile:</b> dopo alcuni giorni di assenza far scorrere per qualche minuto tutti i rubinetti e le docce, prima l\'acqua fredda e poi la calda, evitando di respirare l\'acqua nebulizzata.'},
  {id: 'ww60', g: 'd', t: 'Warmwasser mindestens 60 °C', wann: 'Anlagen mit Warmwasserspeicher', p: /speicher|boiler|warmwasser/i,
    de: '<b>Warmwasserspeicher:</b> Temperatur auf mindestens 60 °C eingestellt lassen, um Legionellen vorzubeugen. Achtung: Bei dieser Temperatur besteht am Hahn Verbrühungsgefahr, wenn kein Mischer eingebaut ist.',
    it: '<b>Accumulo di acqua calda:</b> mantenere la temperatura impostata ad almeno 60 °C per prevenire la legionella. Attenzione: a questa temperatura al rubinetto c\'è pericolo di ustione, se non è installato un miscelatore.'},
  {id: 'filter', g: 'd', t: 'Filter, Druckminderer, Systemtrenner', wann: 'Wenn eingebaut', p: /filter|druckminder|systemtrenn|rückfluss|disconnett/i,
    de: '<b>Filter, Druckminderer und Systemtrenner:</b> In den Abständen laut Hersteller reinigen und warten lassen. Prüfbare Systemtrenner (Typ BA) einmal im Jahr kontrollieren lassen.',
    it: '<b>Filtro, riduttore di pressione e disconnettore:</b> far pulire e revisionare con la frequenza indicata dal fabbricante. I disconnettori controllabili (tipo BA) vanno verificati una volta all\'anno.'},
  {id: 'hebe', g: 'd', t: 'Hebeanlage', wann: 'Abwasser unter der Rückstauebene', p: /hebeanlage|rückstau|sollevamento/i,
    de: '<b>Hebeanlage:</b> Den Alarm beachten und die Anlage regelmäßig warten lassen. Bei Stromausfall die angeschlossenen Abläufe nicht benutzen.',
    it: '<b>Stazione di sollevamento:</b> prestare attenzione all\'allarme e far eseguire la manutenzione periodica. In caso di mancanza di corrente non utilizzare gli scarichi collegati.'},
  {id: 'gasgeruch', g: 'e', t: 'Verhalten bei Gasgeruch', wann: 'Jede Gasanlage', p: /gas/i,
    de: '<b>Gasgeruch:</b> Fenster öffnen, Gashahn schließen, keine Schalter, Klingeln oder Flammen betätigen, das Gebäude verlassen und von draußen den Bereitschaftsdienst des Gasversorgers oder die 112 anrufen.',
    it: '<b>Odore di gas:</b> aprire le finestre, chiudere il rubinetto del gas, non azionare interruttori, campanelli o fiamme, uscire dall\'edificio e chiamare dall\'esterno il pronto intervento gas o il 112.'},
  {id: 'zuluft', g: 'e', t: 'Lüftungsöffnung frei halten', wann: 'Räume mit Gasherd oder offener Kammer', p: /gasherd|lüftungs|ventilaz|aeraz|offene kammer/i,
    de: '<b>Lüftungsöffnungen:</b> Nie verschließen, verkleinern oder verstellen, auch nicht im Winter. Vor dem Einbau von Dunstabzug, Lüftungsanlage oder dichten Fenstern eine Fachfirma fragen.',
    it: '<b>Aperture di ventilazione e aerazione:</b> non chiuderle, ridurle o ostruirle mai, nemmeno d\'inverno. Prima di installare cappe, impianti di ventilazione o finestre a tenuta consultare un\'impresa abilitata.'},
  {id: 'bma', g: 'g', t: 'Brandmeldeanlage: Kontrolle alle 6 Monate', wann: 'Brandmeldeanlagen', p: /brandmeld|rauchmelder|rivelaz/i,
    de: '<b>Brandmeldeanlage:</b> Mindestens alle 6 Monate durch einen qualifizierten Wartungstechniker kontrollieren lassen (UNI 11224) und das Register führen. Melder nicht abdecken oder überstreichen.',
    it: '<b>Impianto di rivelazione incendi:</b> far eseguire il controllo periodico almeno ogni 6 mesi da un tecnico manutentore qualificato (UNI 11224) e tenere il registro. Non coprire né verniciare i rivelatori.'},
  {id: 'hydr', g: 'g', t: 'Hydranten: Kontrolle und Wartung', wann: 'Hydranten und Schlauchhaspeln', p: /hydrant|haspel|idrant|naspi/i,
    de: '<b>Hydranten und Schlauchhaspeln:</b> Mindestens zweimal im Jahr kontrollieren, einmal im Jahr warten und die Schläuche alle 5 Jahre auf Druck prüfen lassen (UNI 10779, UNI EN 671-3). Den Zugang immer frei halten.',
    it: '<b>Idranti e naspi:</b> far eseguire il controllo almeno due volte all\'anno, la manutenzione una volta all\'anno e la prova a pressione delle tubazioni ogni 5 anni (UNI 10779, UNI EN 671-3). Tenere sempre libero l\'accesso.'}
];
const hinwVon = d => (d.hinw = {liste: [], frei: '', freiIt: '', ...(d.hinw || {})});
const hinwText = d => [d.desc, d.waerme, ...(d.materials || []).flatMap(m => [m.name, m.type])].filter(Boolean).join(' ');
const hinwDa = d => !!(d.hinw && ((d.hinw.liste || []).length || (d.hinw.frei || '').trim() || (d.hinw.freiIt || '').trim()));
function tHinw(d) {
  const h = {liste: [], ...(d.hinw || {})}, an = new Set(h.liste.map(x => x.id)), text = hinwText(d);
  const L = HINW.filter(x => d.gewerke.includes(x.g) || an.has(x.id)), offen = L.filter(x => !an.has(x.id) && x.p.test(text));
  return `<div class="card"><div class="row"><h3 style="margin:0">Hinweise für den Betreiber</h3><span class="hint">${h.liste.length ? h.liste.length + ' ausgewählt' : ''}</span><div class="spacer"></div>${offen.length ? `<button class="btn sm pri" data-act="hinwPassend">${offen.length === 1 ? 'Passenden Hinweis' : offen.length + ' passende Hinweise'} anhaken</button>` : ''}</div>
  <p class="hint">Wird als eigene Anlage gedruckt, mit Feld für die Unterschrift des Auftraggebers. Die Erklärung selbst bleibt unverändert.</p>
  <table class="t"><tbody>${L.map(x => `<tr><td style="width:30px"><input type="checkbox" id="hw-${x.id}" data-act="hinwTog" data-id="${x.id}" ${an.has(x.id) ? 'checked' : ''} style="width:auto"></td>
    <td><label for="hw-${x.id}" style="cursor:pointer"><b>${esc(x.t)}</b>${!an.has(x.id) && x.p.test(text) ? ' <span class="badge g">passt</span>' : ''}<br><span class="hint">${esc(x.wann)}</span></label></td></tr>`).join('')}</tbody></table>
  <div class="grid" style="margin-top:10px">${txa('hinw.frei', 'Eigener Hinweis (Deutsch)', d, {rows: 2})}${txa('hinw.freiIt', 'Eigener Hinweis (Italienisch)', d, {rows: 2})}</div></div>`;
}
function hinwSetzen(d, id, an) {
  const h = hinwVon(d), x = HINW.find(y => y.id === id);
  h.liste = h.liste.filter(y => y.id !== id);
  if (an && x) h.liste.push({id, g: x.g, de: x.de, it: x.it});
  const pos = y => HINW.findIndex(z => z.id === y.id); h.liste.sort((a, b) => pos(a) - pos(b));
}
