# Formato della memoria PullMino

Regole comuni a tutte le skill PullMino. Leggile per intero prima di leggere o scrivere la memoria.

## La regola principale

**Non modificare mai i file di memoria direttamente** (niente Edit, Write, sed). Si scrive solo attraverso `pullmino apply`, che applica le garanzie: protegge ciò che l'utente ha scritto a mano, oscura i segreti, scrive tutto o niente, registra l'HEAD nel diario e fa il commit.

Se il comando `pullmino` non esiste, fermati e dillo all'utente (si installa con `npm link` nella cartella del progetto PullMino).

## Dove sta la memoria

```
pullmino status
```

dice dove sta la memoria, fino a che commit è aggiornata, quali commit restano da coprire, quali file citati non esistono più o non sono versionati, quali sezioni sono protette. Non ricalcolare queste cose a mano.

| Modalità | Cartella della memoria | Commit git |
|---|---|---|
| `public` | `<repo>/.pullmino/` | sì, un commit marcato `[pullmino]` |
| `private` | `~/.pullmino/vault/<id>/` | no, nessun file nel repo |

## I file

| File | Contenuto | Lunghezza massima indicativa |
|---|---|---|
| `config.yml` | id, nome, descrizione, lingua, deploy (testo libero: `vps`, `vercel`, `raspberry`, `locale`…), modalità | — |
| `OVERVIEW.md` | cos'è, a cosa serve, stack, come si avvia, dove gira | 60 righe |
| `ARCHITECTURE.md` | moduli, flussi principali, dipendenze esterne, dove sta la logica importante | 120 righe |
| `DECISIONS.md` | decisioni: contesto, scelta, alternative scartate | 15 righe per voce |
| `JOURNAL.md` | diario per sessione, dalla voce più recente alla più vecchia | 150 righe |
| `NEXT.md` | dove sono rimasto, cosa manca, cosa non funziona, idee | 50 righe |
| `HOTSPOTS.md` | zone fragili, hack, debiti tecnici | 60 righe |

I modelli sono in `~/.claude/skills/pullmino-bootstrap/templates/`.

## Regole di scrittura

1. **Scrivi per un umano che torna dopo mesi.** Frasi brevi e complete, niente gergo interno, niente elenchi di file senza spiegazione. Meglio una cosa in meno che una pagina in più.
2. **Usa la lingua indicata in `config.yml`** (default: italiano).
3. **Cita file concreti**: percorsi relativi alla radice del repo, tra backtick, con almeno una `/` quando possibile (es. `src/auth/session.ts`, `src/auth/session.ts:42`). Cita solo file che esistono davvero: vengono verificati (tranne nel diario, che è storia: una voce può citare un file poi cancellato). Non mettere tra backtick cose che non sono file ma contengono una `/` (es. il nome di un repo GitHub).
4. **File non versionati.** Se citi un file che git non versiona (non ancora committato, o ignorato), dillo nel testo ("non committato") e non metterlo tra i file "da leggere per primi": chi legge la memoria da un'altra copia del repo non lo trova.
5. **Non duplicare i documenti del progetto.** Se il progetto ha già documenti propri (un `ARCHITECTURE.md` alla radice, una roadmap, una guida di installazione), la memoria li riassume in poche righe e rimanda a loro. Non li ricopia.
6. **Non inventare motivazioni.** Se non sai perché una cosa è fatta così, scrivilo ("motivo non noto") oppure chiedilo all'utente.
7. **Mai segreti.** Non leggere i file `.env*`. Non scrivere nella memoria chiavi, token, password, stringhe di connessione con credenziali: scrivi solo il nome della variabile. `pullmino apply` oscura ciò che riconosce, ma non contarci.
8. **Modifiche mirate.** Cambia solo le sezioni che devono cambiare.

## Ancore

Ogni sezione gestita ha un'ancora subito sotto il titolo:

```markdown
## Autenticazione
<!-- pm:id=auth hash=3fa9c1d2 -->
```

- L'**id** è breve, minuscolo, con trattini, stabile nel tempo e unico nel file. Le operazioni indicano le sezioni per id, non per titolo.
- L'**hash** lo scrive `pullmino apply`: non scriverlo e non correggerlo mai tu. Serve a riconoscere le modifiche fatte a mano.

## Provenienza

Ogni voce di `DECISIONS.md` e di `JOURNAL.md` dichiara da dove viene l'informazione:

| Valore | Significato | Affidabilità |
|---|---|---|
| `sessione` | detta o decisa durante la sessione di lavoro in corso | alta |
| `utente` | scritta o confermata dall'utente | alta |
| `documento` | scritta in un documento del progetto (README, documento di architettura, roadmap, descrizione di una PR): cita quale | buona, ma può essere invecchiata |
| `ricostruito` | dedotta a posteriori da codice e commit, senza che nessuno l'abbia scritta | ipotesi |

- Non promuovere mai da solo una voce `ricostruito` a `utente`: serve la conferma esplicita dell'utente.
- Una voce ha una sola provenienza. Se mescola fonti diverse, dividila in due voci oppure usa la provenienza meno affidabile tra quelle presenti.

## Le operazioni

Scrivi le operazioni in un file YAML **fuori dal repo** (per esempio in `/tmp`), poi:

```
pullmino apply /tmp/pullmino-ops.yml --dry-run      # mostra il diff, non scrive
pullmino apply /tmp/pullmino-ops.yml --commit "wrap: <titolo>"
```

In YAML i testi su più righe si scrivono con il blocco `|`, senza dover fare escape di virgolette e backtick:

```yaml
# Nuova voce di diario, in cima. Data di oggi e HEAD li mette il comando.
- op: journal-add
  title: Login con magic link
  source: sessione
  content: |
    - Sostituito il login con password con un magic link, perché gli utenti la dimenticavano (`src/auth/magic.ts`).
    - Scartato OAuth: troppo lavoro per un solo utente.

# Aggiorna la voce di diario di oggi (secondo wrap nella stessa sessione).
- op: journal-update
  title: Login con magic link e pagina profilo     # facoltativo
  append: |
    - Aggiunta la pagina profilo (`src/app/profile/page.tsx`).

# Sostituisce il contenuto di una sezione esistente (il titolo e l'ancora restano).
- op: replace
  file: NEXT.md
  id: punto
  content: |
    Il login funziona. Stavo per collegare le notifiche.

# Aggiunge una sezione nuova, in fondo al file (o dopo la sezione indicata con "after").
- op: add
  file: DECISIONS.md
  id: d-004
  title: D-004 · Magic link al posto della password
  source: sessione
  date: 2026-11-14
  content: |
    **Contesto:** …
    **Scelta:** …
    **Alternative scartate:** …
    **File:** `src/auth/magic.ts`

# Riassume in una sola voce tutte le voci di diario di un mese (solo mesi più vecchi di 60 giorni,
# dopo il sì dell'utente). Data, HEAD e provenienza li ricava il comando dalle voci che sostituisce.
- op: journal-compact
  month: 2026-08
  content: |
    - Rifatta l'importazione dei dati, perché quella vecchia perdeva le righe duplicate (`src/import/run.ts`).
    - Abbandonato il tema scuro: troppo lavoro per l'uso che se ne fa.

# Elimina una sezione: solo dopo il sì dell'utente, con --allow-delete.
- op: delete
  file: HOTSPOTS.md
  id: login-fragile

# Crea un file che non esiste ancora (solo nel bootstrap): il contenuto è il file intero, con le ancore senza hash.
- op: create
  file: OVERVIEW.md
  content: |
    # nome – Panoramica

    ## In breve
    <!-- pm:id=in-breve -->
    …
```

Cosa fa il comando, e cosa devi fare tu con il risultato:

- **Operazioni scartate.** Un'operazione su un id che non esiste, malformata o su una sezione protetta viene scartata e segnalata; le altre vengono applicate. Leggi sempre l'elenco delle scartate e correggi.
- **Sezioni protette.** Una sezione marcata `<!-- pullmino:manual -->` o modificata a mano dall'utente non viene sovrascritta. Mostra all'utente la modifica che vorresti fare e, solo dopo un sì esplicito, ripeti con `--force <id>` (per la voce di diario: `--force journal`).
- **Segreti.** Se il comando segnala di aver oscurato qualcosa, dillo all'utente.
- **Avvisi di lunghezza.** Accorcia o compatta.

## Voci del diario

- Una voce per sessione, non una per commit. Più commit vicini con lo stesso scopo stanno nella stessa voce.
- Se la memoria viene aggiornata più volte nella stessa sessione, si aggiorna la voce di quella sessione (`journal-update`) invece di aggiungerne un'altra. Le voci di altre sessioni non si modificano.
- 2–6 punti: cosa è stato fatto *e perché*, con i file principali.
- Quando il diario supera la lunghezza massima, `pullmino context wrap` indica i mesi che si possono compattare: proponi all'utente di riassumerli in una voce per mese (`journal-compact`). La voce riassunta prende la provenienza meno affidabile tra quelle che sostituisce.

## Voci delle decisioni

```markdown
## D-003 · Titolo della decisione
<!-- pm:id=d-003 source=sessione date=2026-11-14 -->
**Contesto:** il problema da risolvere.
**Scelta:** cosa si è deciso.
**Alternative scartate:** cosa no, e perché.
**File:** `src/...`
```

Numerazione progressiva, voci nuove in fondo. Una decisione superata non si cancella: si aggiunge `**Stato:** sostituita da D-00X`.

## Cosa non fare mai

- Modificare i file di memoria senza passare da `pullmino apply`.
- Modificare il codice sorgente o qualunque file fuori dalla memoria (unica eccezione: la sezione nel `CLAUDE.md`, previa conferma, tramite `pullmino init --claude-md`).
- Fare `git push`.
- Scrivere la memoria durante il lavoro di sviluppo: si scrive solo con `/pullmino-bootstrap` e `/pullmino-wrap`.
