# pullmino – Architettura

## Mappa
<!-- pm:id=mappa hash=e7b14ba3 -->
Due livelli con compiti separati:

- **Skill** (capire, riassumere, intervistare, decidere cosa scrivere): le esegue l'agente dentro la sessione di Claude Code.
- **CLI deterministica** (dove sta la memoria, cosa è già coperto, cosa è rotto, e la scrittura con le garanzie): il comando `pullmino`, senza LLM. Il codice è in `src/`.

Ogni skill chiede i dati alla CLI (`pullmino context`, `pullmino tour --json`), poi scrive un elenco di operazioni che `pullmino apply` applica ai sei file markdown. Le skill non modificano mai la memoria direttamente. Le regole sono in `skills/_shared/FORMAT.md`.

## Moduli
<!-- pm:id=moduli hash=8887c0c6 -->
Skill:
- `skills/pullmino-bootstrap/SKILL.md` – prima memoria di un progetto, anche esistente: scansione, storia git, intervista, scrittura.
- `skills/pullmino-wrap/SKILL.md` – chiusura di sessione: unico momento in cui la memoria viene aggiornata. Ha una modalità `--auto` senza domande.
- `skills/pullmino-tour/SKILL.md` – briefing di rientro, in sola lettura.
- `skills/_shared/FORMAT.md` – regole comuni e sintassi delle operazioni. `skills/_shared/templates/en/` e `skills/_shared/templates/it/` – modelli dei sei file, uno per lingua.

CLI:
- `src/cli.ts` – definizione dei comandi. `src/commands/` – un file per comando. I messaggi sono in inglese.
- `src/memory/lang.ts` – i testi che seguono la lingua della memoria (`en`, `it`): tour, titolo delle voci compattate, sezione del `CLAUDE.md`, etichette di `HOTSPOTS.md`.
- `src/commands/hook.ts` – gli hook di Claude Code e la loro installazione. `src/core/sessionLog.ts` – inizio e fine delle sessioni, sessioni chiuse senza wrap.
- `src/commands/hints.ts` – indizi per il wrap: possibili decisioni, mesi del diario da compattare.
- `src/commands/wrap.ts` – wrap non interattivo tramite `claude -p`.
- `src/memory/sections.ts` – lettura e scrittura dei file di memoria: sezioni, ancore, hash.
- `src/memory/ops.ts` – il motore delle operazioni usato da `apply`.
- `src/memory/refs.ts` – riconoscimento dei file citati nella memoria.
- `src/core/` – config, registro dei progetti, percorsi, ricerca della memoria.
- `src/git/` – chiamate a git e commit della memoria.
- `src/safety/` – filtro dei segreti e file da non leggere.
- `test/` – test con Vitest, su repo git temporanei.
- `.github/workflows/ci.yml` – a ogni push su `main` e a ogni pull request: controllo dei tipi, build e test con Node 22 e 24.

Sito:
- `docs/` – pagine statiche in inglese (`docs/index.html`) e in italiano (`docs/it/index.html`), senza JavaScript e con i font serviti in locale. GitHub Pages le pubblica da `main` a ogni push.

`FORMAT.md` e `templates` sono condivisi tra le skill con link simbolici relativi.

## Flussi principali
<!-- pm:id=flussi hash=73be018b -->
**Trovare la memoria.** Se nel repo c'è `.pullmino/config.yml` la modalità è `public`. Altrimenti si cerca il percorso del repo in `~/.pullmino/projects.json` e si usa `~/.pullmino/vault/<id>/` (modalità `private`). Codice: `src/core/project.ts`.

**Sapere cosa manca.** La voce più recente di `JOURNAL.md` registra l'HEAD di quel momento (`pm:entry head=…`). I commit successivi, esclusi quelli che toccano solo `.pullmino/`, sono "da coprire". Se quell'hash non è più nella storia (rebase, amend, squash) si ripiega sulla data della voce. Codice: `src/commands/status.ts`.

**Scrivere la memoria.** La skill scrive un file YAML di operazioni (`replace`, `add`, `delete`, `journal-add`, `journal-update`, `journal-compact`, `create`). `pullmino apply` scarta quelle non valide, oscura i segreti, scrive tutti i file oppure nessuno e fa un commit marcato `[pullmino]`. Codice: `src/memory/ops.ts`, `src/commands/apply.ts`.

**Proteggere le modifiche manuali.** L'ancora di ogni sezione contiene l'hash del contenuto scritto da PullMino. Se il contenuto non corrisponde più all'hash, la sezione è stata modificata a mano e `apply` non la sovrascrive senza `--force`. Vale in entrambe le modalità. Codice: `src/memory/sections.ts`.

**Seguire le sessioni.** All'avvio di una sessione di Claude Code un hook annota l'HEAD di partenza nello stato locale. Alla chiusura, se la sessione ha lasciato commit che il diario non registra, viene segnata come chiusa senza wrap; `status`, `check`, `tour` e la sessione successiva lo segnalano. Un wrap che copre quei commit toglie la segnalazione. Il record della sessione resta anche dopo la chiusura: se la stessa sessione viene ripresa conserva l'HEAD di partenza e non è più segnalata; viene dimenticato dopo 30 giorni senza attività. Durante il wrap la stessa annotazione separa i commit della sessione da quelli fatti fuori. Codice: `src/core/sessionLog.ts`.

## Dati
<!-- pm:id=dati hash=c33c877c -->
Nessun database.
- `~/.pullmino/config.yml` – config globale, facoltativa: `language` delle memorie nuove (default `en`), `fleet_dir` per M3.
- `~/.pullmino/projects.json` – registro: id, nome, percorso, modalità, remote.
- `~/.pullmino/local/<id>.json` – stato locale: data e commit dell'ultimo tour, sessioni con il loro HEAD di partenza (anche quelle chiuse, per 30 giorni, così una ripresa conserva l'inizio), sessioni chiuse senza wrap.
- `~/.pullmino/vault/<id>/` – memoria dei progetti in modalità `private`.

## Da leggere per primi
<!-- pm:id=da-leggere hash=244e003c -->
1. `pullmino.md` – la specifica (rev. 3) con roadmap e registro delle decisioni.
2. `skills/_shared/FORMAT.md` – il formato della memoria: è il contratto di tutto.
3. `skills/pullmino-wrap/SKILL.md` – la skill da cui dipende la qualità della memoria nel tempo.
4. `src/memory/ops.ts` – il motore delle operazioni: qui stanno le garanzie.
5. `test/flow.test.ts` – il percorso completo bootstrap, wrap, modifica a mano, tour, come lo eseguono le skill.
