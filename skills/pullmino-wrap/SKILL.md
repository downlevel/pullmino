---
name: pullmino-wrap
description: Chiude una sessione di sviluppo aggiornando la memoria PullMino del progetto - diario, prossimi passi, decisioni prese, zone fragili - a partire da ciò che è successo nella sessione e dai commit non ancora registrati. Usala a fine sessione, quando l'utente dice "chiudiamo", "per oggi basta", "aggiorna la memoria", "salva dove siamo arrivati", "fai il wrap", o dice /pullmino-wrap.
---

# pullmino-wrap — chiusura di sessione

È l'**unico momento** in cui la memoria del progetto viene aggiornata. Il tuo vantaggio rispetto a qualunque analisi a posteriori: sei appena stato nella sessione, quindi sai *perché* le cose sono state fatte, quali alternative sono state scartate e cosa è rimasto a metà. Usa questo, non limitarti a riassumere i diff.

## Prima di tutto

1. Leggi per intero `~/.claude/skills/pullmino-wrap/FORMAT.md`: formato, regole e sintassi delle operazioni.
2. Esegui `pullmino context wrap` dalla cartella del repo. Ti dà, già filtrati: i commit da coprire con i loro diff, divisi tra quelli di questa sessione e quelli fatti fuori; le sessioni chiuse senza wrap; il lavoro non committato; gli indizi sulle possibili decisioni; i mesi del diario da compattare; lo stato della memoria e le sezioni protette.
   - Se la memoria non esiste, proponi `/pullmino-bootstrap` e fermati.
3. Leggi `NEXT.md` e le prime due o tre voci di `JOURNAL.md` nella cartella della memoria. Gli altri file leggili solo se devi modificarli.

## Passo 1 — Raccogliere

Metti insieme tre fonti, in quest'ordine di affidabilità:

1. **La sessione in corso**: cosa ha chiesto l'utente, cosa è stato fatto, cosa è stato deciso e perché, cosa è stato provato e scartato, cosa non ha funzionato. Provenienza `sessione`.
2. **I commit da coprire e il lavoro non committato**, dal contesto.
3. **Commit che non vengono da questa sessione** (fatti prima, o altrove): riassumili in una voce di diario separata con provenienza `ricostruito`. Non attribuire loro motivazioni che non conosci.
   - Il contesto li elenca sotto "Fatti fuori da questa sessione", con il testo completo dei messaggi di commit. Se dice che l'inizio della sessione non è noto, distinguili tu: sono tuoi solo i commit che hai fatto in questa conversazione.
   - Se il contesto elenca "Sessioni chiuse senza wrap", il perché di quei commit può stare nelle trascrizioni: `pullmino sessions` le elenca, `pullmino sessions show <file>` stampa ciò che ha scritto l'utente. Ciò che l'utente ha scritto lì vale come provenienza `utente`; il resto resta `ricostruito`.

Se non c'è niente da registrare (nessun commit da coprire, nessuna modifica, nessuna decisione presa in sessione) dillo in una riga e fermati: non scrivere voci vuote.

Se in questa conversazione hai già fatto un wrap, raccogli solo ciò che è successo **dopo**: il resto è già nella memoria.

## Passo 2 — Tre domande

Chiedi all'utente, in un solo messaggio breve:

1. **Dove sei arrivato?**
2. **Cosa manca?**
3. **Cosa non funziona?**

Per ogni domanda proponi tu la risposta che ricavi dalla sessione, così l'utente deve solo confermare o correggere. Può scrivere "ok" o "salta": in quel caso usa le tue proposte. Se l'utente ha già detto queste cose durante la sessione, non richiederle: riassumile e chiedi solo conferma.

## Passo 3 — Preparare le operazioni

Scrivi le operazioni in un file YAML fuori dal repo (es. `/tmp/pullmino-ops.yml`), con la sintassi descritta in `FORMAT.md`:

- **Diario** — `journal-add`: una voce per questa sessione, 2–6 punti su cosa è stato fatto *e perché*, con i file principali.
  - **Commit fatti fuori sessione**: una seconda `journal-add` con `source: ricostruito` e la `date` dell'ultimo di quei commit. Mettila **prima** nel file delle operazioni: ogni `journal-add` finisce in cima, quindi la voce di questa sessione va per ultima.
  - **Secondo wrap nella stessa sessione**: se in questa conversazione hai già scritto la voce (con un wrap precedente o con il bootstrap), usa `journal-update` con `append`, e `title` se il titolo non descrive più la sessione.
  - Una voce di un'altra sessione non si tocca mai, nemmeno se è di oggi: in quel caso `journal-add`.
- **`NEXT.md`** — `replace` delle sezioni che cambiano: aggiorna "dove sono rimasto"; togli ciò che è stato fatto; aggiungi ciò che è emerso; la prossima cosa concreta va per prima. Deve restare corto: è la pagina che si legge al rientro.
- **`DECISIONS.md`** — `add`: se in sessione è stata presa una scelta che fra sei mesi qualcuno si chiederà "perché è così?" (una libreria, uno schema dati, un'architettura, una rinuncia). **Mostra la voce all'utente e includila solo dopo conferma.** Non registrare come decisioni i dettagli di implementazione.
  - Parti da ciò che è stato detto in sessione, poi guarda "Possibili decisioni da registrare" nel contesto: dipendenze aggiunte o tolte, schema dei dati, deploy, cartelle nate o sparite, commit che parlano di una sostituzione. Sono indizi: per ognuno chiediti se dietro c'è una scelta, e se non sai il perché chiedilo all'utente invece di inventarlo.
  - Una decisione che ne supera un'altra non la cancella: `replace` della vecchia aggiungendo `**Stato:** sostituita da D-00X`.
- **Compattazione del diario** — solo se il contesto ha la sezione "Diario da compattare": proponi all'utente i mesi indicati e, dopo un sì, una `journal-compact` per mese. Il riassunto tiene i fatti e i perché che servono ancora, in 3–6 punti, e non aggiunge nulla che le voci originali non dicano.
- **`ARCHITECTURE.md`, `OVERVIEW.md`** — `replace` della singola sezione, solo se la sessione ha cambiato davvero moduli, flussi, stack, comandi di avvio o deploy.
- **`HOTSPOTS.md`** — `add` per le zone fragili nuove (hack introdotti, workaround, cose "funziona ma non so perché"); `delete` per quelle risolte, dopo conferma.

Controlla anche, dal contesto:

- **File citati che non esistono più**: se in questa sessione un file è stato spostato o cancellato, correggi la sezione che lo cita.
- **File citati ma non versionati**: se ora sono committati non c'è nulla da fare; altrimenti il testo deve dire che non lo sono.

## Passo 4 — Applicare

1. Prova: `pullmino apply /tmp/pullmino-ops.yml --dry-run`. Leggi il diff e le operazioni scartate.
2. **Sezioni protette**: se un'operazione è scartata perché la sezione è stata modificata a mano o è marcata manuale, mostra all'utente cosa vorresti cambiare. Solo dopo un sì, aggiungi `--force <id>`; altrimenti togli l'operazione.
3. Applica: `pullmino apply /tmp/pullmino-ops.yml --commit "wrap: <titolo della voce di diario>"`, con gli eventuali `--force` e `--allow-delete` confermati.
   - In modalità `public` il comando fa un solo commit con i soli file della memoria. In modalità `private` non committa nulla.
   - Se il comando rifiuta il commit perché l'autore git non è configurato, riferiscilo all'utente con le istruzioni che il comando stampa.
4. Verifica che l'output dica "Commit ancora da coprire: 0" e che non ci siano avvisi rimasti. Non fare push.
5. Chiudi con un riepilogo di 3–5 righe: cosa hai registrato, la prossima cosa da fare secondo `NEXT.md`, ed eventuali cose che l'utente dovrebbe sistemare (lavoro non committato, decisioni non confermate, segreti oscurati).

## Modalità non interattiva (`--auto`)

Se l'argomento inizia con `--auto`, stai girando senza utente: ti ha lanciato `pullmino wrap --auto` per recuperare commit rimasti fuori dalla memoria. L'argomento che segue `--auto` è il percorso in cui scrivere il file delle operazioni. In questa modalità:

- **Non fare domande** e non aspettare conferme: nessuno risponde.
- Non c'è una sessione da ricordare. Scrivi **una sola voce di diario** con `source: ricostruito`, a partire dai commit da coprire e dai loro messaggi. Il perché scritto nel messaggio di un commit (il contesto lo riporta sotto il titolo, con `>`) va riportato, indicando che viene dal messaggio. Dove non è scritto, scrivi "motivo non noto".
- Aggiorna `NEXT.md` solo per togliere ciò che i commit mostrano fatto. Non riscrivere "dove sono rimasto" a intuito.
- **Niente che richieda una conferma**: nessuna voce in `DECISIONS.md`, nessuna `delete`, nessuna `journal-compact`, nessun `--force`. Se un'operazione viene scartata perché la sezione è protetta, toglila.
- Le possibili decisioni che vedi nel contesto elencale nell'ultimo punto della voce di diario ("Da confermare: …"), così il prossimo wrap interattivo le può proporre.
- Correggi i file citati che non esistono più, se i commit mostrano dove sono finiti.
- Applica con `pullmino apply <file> --commit "wrap automatico: <titolo>"` e chiudi con il riepilogo, indicando che la voce è una ricostruzione.
