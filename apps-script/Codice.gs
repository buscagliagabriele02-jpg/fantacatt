/**
 * Fantacatt: sincronizzazione automatica Google Sheet → sito.
 * Il foglio segna ogni modifica; ogni 10 minuti, se c'è un segno, le celle vengono inviate al database Firebase.
 * Installazione: incolla questo file in Estensioni → Apps Script, poi esegui una volta "installa".
 */
const PROGETTO_FIREBASE = 'fantacatt-59892';
// Fogli inviati al sito (i fogli che iniziano con "Listone" vengono inviati sempre)
const FOGLI = ['Buscaglia', 'Fall', 'Ghizzoni', 'Laamiri', 'Laffranchi', 'Necchi', 'Foffano', 'Ficara', 'Veneruso', 'Zaccaro',
  'Salary Cap', 'Montepremi 2026_27', 'Previsione Montepremi 2028', 'Albo doro', 'Draft Serie B', 'Saldo versamento 2025-26', 'Algoritmo'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Fantacatt')
    .addItem('Aggiorna il sito adesso', 'aggiornaOra')
    .addItem('Installa aggiornamento automatico', 'installa')
    .addToUi();
}

/** Da eseguire una volta: il foglio segna ogni modifica, il controllo ogni 10 minuti invia i dati solo se c'è un segno. */
function installa() {
  const mie = ['sincronizza', 'controlla', 'segnaModifica', 'controlloGiornaliero'];
  ScriptApp.getProjectTriggers().filter(t => mie.includes(t.getHandlerFunction())).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('segnaModifica').forSpreadsheet(SpreadsheetApp.getActive()).onChange().create();
  ScriptApp.newTrigger('controlla').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('controlloGiornaliero').timeBased().everyDays(1).atHour(4).create();
  const n = sincronizza(true);
  try { SpreadsheetApp.getUi().alert('Aggiornamento automatico attivo: il sito si aggiorna entro 10 minuti da ogni modifica. Fogli inviati: ' + n); } catch (e) {}
}

/** Ogni modifica al foglio: solo un segno, istantaneo. */
function segnaModifica() {
  PropertiesService.getScriptProperties().setProperty('modificato', '1');
}

/** Ogni 10 minuti: se nessuno ha modificato il foglio si ferma subito. */
function controlla() {
  if (PropertiesService.getScriptProperties().getProperty('modificato') !== '1') return 0;
  return sincronizza(false);
}

/** Una volta al giorno, di notte: controllo completo (copre anche modifiche fatte senza aprire il foglio). */
function controlloGiornaliero() {
  return sincronizza(false);
}

function aggiornaOra() {
  const n = sincronizza(true);
  try { SpreadsheetApp.getActive().toast('Sito aggiornato: ' + n + ' fogli inviati', 'Fantacatt', 5); } catch (e) {}
}

/** Legge il foglio, e se è cambiato dall'ultimo invio lo scrive su Firestore. Restituisce il numero di fogli inviati. */
function sincronizza(forza) {
  const props = PropertiesService.getScriptProperties();
  props.setProperty('modificato', '0'); // le modifiche fatte durante l'invio verranno riprese al giro dopo
  const ss = SpreadsheetApp.getActive(), tz = ss.getSpreadsheetTimeZone() || Session.getScriptTimeZone() || 'Europe/Rome';
  const memo = {}, serial = d => { const t = d.getTime(); if (!(t in memo)) { const s = Utilities.formatDate(d, tz, 'yyyy-MM-dd').split('-').map(Number); memo[t] = Date.UTC(s[0], s[1] - 1, s[2]) / 864e5 + 25569; } return memo[t]; };
  const fogli = {};
  ss.getSheets().forEach(sh => {
    const nome = sh.getName();
    if (!FOGLI.includes(nome) && !/^Listone/i.test(nome)) return;
    const v = sh.getDataRange().getValues(), celle = {};
    for (let r = 0; r < v.length; r++) for (let c = 0; c < v[r].length; c++) {
      let x = v[r][c];
      if (x === '' || x === null) continue;
      if (x instanceof Date) x = serial(x);
      celle[(r + 1) + ',' + (c + 1)] = x;
    }
    fogli[nome] = JSON.stringify(celle);
  });
  const nomi = Object.keys(fogli).sort();
  const impronta = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, nomi.map(n => n + fogli[n]).join('|')));
  if (!forza && props.getProperty('impronta') === impronta) return 0;

  const base = 'projects/' + PROGETTO_FIREBASE + '/databases/(default)/documents/';
  const ora = new Date().toISOString();
  const writes = nomi.map(n => ({ update: { name: base + 'raw/' + n.replace(/[^A-Za-z0-9_-]/g, '_'), fields: { name: { stringValue: n }, json: { stringValue: fogli[n] }, at: { timestampValue: ora } } } }));
  writes.push({ update: { name: base + 'league/sync', fields: {
    at: { timestampValue: ora }, sheets: { arrayValue: { values: nomi.map(n => ({ stringValue: n })) } },
    by: { stringValue: Session.getEffectiveUser().getEmail() }, file: { stringValue: ss.getName() } } } });
  const res = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/' + base.replace(/documents\/$/, 'documents:commit'), {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    payload: JSON.stringify({ writes })
  });
  if (res.getResponseCode() !== 200) throw new Error('Firestore ha risposto ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 500));
  props.setProperty('impronta', impronta);
  return nomi.length;
}
