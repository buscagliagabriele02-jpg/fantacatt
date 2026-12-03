# Sezione Mercato

Sviluppata il 3/12/2026 (vista #mercato, solo admin). Storico in Firestore `league/ops` (un documento, ~1 MB ≈ 2.500 operazioni);
ogni operazione si applica sopra ai dati del foglio e si può revocare. Regola ingaggio scambi: quella indicata dall'utente.

## Bozza originale

Schermate: https://claude.ai/artifact/M3ZX5Dry9HbxNnXxX7mDca (canvas "Fantacatt · Sezione Mercato")

1. Mercato: "Acquisto all'asta", "Calciomercato", ultime operazioni (etichetta gialla se sotto il 70% dell'Algo).
2. Acquisto all'asta: giocatore svincolato dal listone → squadra → costo. Ingaggio = costo ÷ 4.
3. Calciomercato: giocatore in rosa (la squadra che cede è automatica) → squadra che acquista → prezzo.
4. Avviso unico (solo calciomercato): prezzo < 70% dell'Algo → "Cambia prezzo" / "Registra comunque" (resta segnalato nello storico).
5. Riepilogo dell'operazione registrata, con "Annulla operazione".

## Regole indicate dall'utente (30/11/2026)
- Asta: ingaggio = valore acquisto ÷ 4.
- Calciomercato: se acquisto > cartellino → acquisto ÷ 4; se acquisto < cartellino → cartellino × 0,7 ÷ 4.
- Segnalare solo le operazioni sotto il 70% del valore Algo, e solo nel calciomercato: all'asta la regola non vale (nessun riferimento all'Algo nella schermata d'asta).

## Da chiarire prima di sviluppare
- Il foglio torna con: ingaggio = max(prezzo, cartellino × 0,7) ÷ 4 (es. Raspadori 6,50 vs cartellino 8,50 → 1,63 nel foglio, 1,49 con la regola indicata).
- Cartellino dopo uno scambio sotto il valore: cartellino × 0,7? (Dovbyk 15,00 → 10,50 nel foglio)
- Scadenza: asta → 30/6/2030? Scambio → scadenza invariata?
