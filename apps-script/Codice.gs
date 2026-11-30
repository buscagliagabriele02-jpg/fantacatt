/**
 * Fantacatt: sincronizzazione automatica Google Sheet → sito.
 * Ogni 10 minuti legge il foglio e, se qualcosa è cambiato, invia le celle al database Firebase.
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

/** Da eseguire una volta: crea l'aggiornamento automatico ogni 5 minuti e invia subito i dati. */
function installa() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sincronizza').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sincronizza').timeBased().everyMinutes(10).create();
  const n = sincronizza(true);
  try { SpreadsheetApp.getUi().alert('Aggiornamento automatico attivo (ogni 10 minuti). Fogli inviati al sito: ' + n); } catch (e) {}
}

function aggiornaOra() {
  const n = sincronizza(true);
  try { SpreadsheetApp.getActive().toast('Sito aggiornato: ' + n + ' fogli inviati', 'Fantacatt', 5); } catch (e) {}
}

/** Legge il foglio, e se è cambiato dall'ultimo invio lo scrive su Firestore. Restituisce il numero di fogli inviati. */
function sincronizza(forza) {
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
  const props = PropertiesService.getScriptProperties();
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
