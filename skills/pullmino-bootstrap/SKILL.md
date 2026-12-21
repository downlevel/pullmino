---
name: pullmino-bootstrap
description: Crea la prima memoria PullMino di un progetto, anche già esistente - analizza codice e storia git, ricostruisce panoramica, architettura, decisioni, diario e zone fragili, poi intervista l'utente sui punti che non si possono dedurre. Usala quando l'utente vuole "inizializzare PullMino", "creare la memoria del progetto", "applicare PullMino a questo repo", "documentare un progetto esistente per ritrovarmi", o dice /pullmino-bootstrap.
---

# pullmino-bootstrap — prima memoria di un progetto

Costruisci la memoria di un progetto perché il suo proprietario possa capirlo e riprenderlo dopo mesi **senza aprire il codice**. Il progetto può essere nuovo o esistere da tempo.

Il lavoro lo conduci tu nella conversazione principale: serve dialogare con l'utente.

## Prima di tutto

1. Leggi per intero `~/.claude/skills/pullmino-bootstrap/FORMAT.md`: formato, regole e sintassi delle operazioni.
2. Esegui `pullmino context bootstrap` dalla cartella del repo. Raccoglie in un colpo solo: manifest e documenti trovati, struttura per cartella, file più grandi e più modificati, storia dei commit, TODO nel codice, branch non uniti, lavoro non committato, trascrizioni delle sessioni disponibili.
   - Se la cartella non è un repo git, dillo all'utente e fermati.
   - Se la memoria **esiste già**, non rigenerarla: dillo e proponi `/pullmino-wrap` (per aggiornarla) o `/pullmino-tour` (per leggerla).

## Passo 1 — Impostazione

Ricava da solo ciò che puoi, poi chiedi conferma con una sola chiamata a `AskUserQuestion`:

- **Nome e descrizione**: dal manifest (`package.json`, `pyproject.toml`, `pom.xml`…) o dal README.
- **Deploy**: dove gira davvero il progetto, in una o due parole. È un testo libero: `vercel` (se c'è `vercel.json` o `.vercel/`), `vps` (unit systemd, nginx/caddy, `docker-compose.yml` su un server), ma anche `raspberry`, `locale`, `github-pages`… Se non è chiaro, chiedilo.
- **Modalità**: guarda il remote indicato nel contesto. Se `gh` è installato, `gh repo view --json visibility`. Se il repo è **pubblico** proponi `private` (la memoria resta fuori dal repo, in `~/.pullmino/vault/`); se è privato proponi `public` (la memoria sta in `.pullmino/` e viene versionata). Se non riesci a capire la visibilità, chiedilo.
- **Lingua**: default italiano.

## Passo 2 — Leggere il progetto

Obiettivo: capire cosa fa, come è fatto, come si avvia. Leggi, non tirare a indovinare.

- Parti dalla struttura e dall'elenco dei file più grandi e più modificati che hai nel contesto. Ignora lockfile, cartelle di build, asset binari, codice generato o di terze parti.
- Manifest, README, `CLAUDE.md`, documenti esistenti, config di deploy, entry point, schema del database, rotte/API, test.
- **Se il progetto ha già documenti propri** (architettura, roadmap, guida di installazione): leggili, sono la fonte migliore dopo l'utente. Nella memoria riassumili e rimanda a loro, senza ricopiarli. Ciò che prendi da lì ha provenienza `documento`.
- **Repo grandi** (oltre ~300 file): procedi una cartella alla volta. Per ogni cartella annota in 3–5 righe cosa contiene, poi componi la visione d'insieme da queste note. Leggi per intero solo i file che reggono l'architettura.
- Non leggere mai i file `.env*`: per le variabili d'ambiente basta `.env.example` o i punti del codice dove vengono usate.

## Passo 3 — Ricostruire la storia

- I messaggi di commit sono nel contesto, dal più vecchio.
- Individua le **fasi** del progetto (avvio, grandi funzioni aggiunte, riscritture, cambi di rotta). Guarda il diff solo dei commit chiave (`git show --stat <hash>`, poi il diff se serve). Non leggere tutta la storia riga per riga.
- Se `gh` è disponibile: PR unite e issue (`gh pr list --state merged --limit 50`, `gh issue list --state all --limit 50`). Spesso contengono il perché.
- **Trascrizioni delle sessioni Claude Code**, se ci sono ancora:
  - il contesto le elenca;
  - `pullmino sessions show <file>` stampa solo ciò che ha scritto l'utente.

  Sono la fonte migliore per capire le intenzioni. Leggi le più grandi e le più recenti (al massimo una decina) e cerca richieste, cambi di idea, vincoli dichiarati. Ciò che l'utente ha scritto lì vale come provenienza `utente`.
- Il diario retroattivo è **compresso per fasi**: 3–8 voci in tutto, non una per commit. Ogni voce ha la data di fine fase e, nell'ancora, `head=<hash dell'ultimo commit della fase>`. La voce più recente, in cima, **non indica `head`**: lo mette `pullmino apply`.

## Passo 4 — Zone fragili e punti aperti

- `TODO`, `FIXME`, `HACK` e file più modificati: sono nel contesto.
- File molto grandi, logica duplicata, parti senza test, workaround commentati, dipendenze molto vecchie.
- Per `NEXT.md`: TODO, issue aperte, branch non uniti e modifiche non committate (nel contesto), ultime voci del README o di file tipo `TASKS.md`.

Segnala solo ciò che conta davvero: 3–8 zone fragili ben spiegate valgono più di trenta righe.

## Passo 5 — Intervista

Prima di scrivere, mostra all'utente:

1. **Cosa hai capito**, in 8–12 righe: cos'è il progetto, come è fatto, le fasi della storia.
2. **Cosa non sei riuscito a ricostruire**, come domande mirate e concrete. Da 3 a 6, le più importanti. Esempi:
   - "A marzo sei passato da SQLite a Postgres: perché?"
   - "La cartella `legacy/` è ancora usata o si può ignorare?"
   - "Qual è la prossima cosa che volevi fare?"
   - "C'è qualcosa che sai essere rotto o fragile e che dal codice non si vede?"

Fai le domande in un unico messaggio di testo. L'utente può rispondere a tutte, a qualcuna, o scrivere "salta". Non insistere.

Le risposte entrano nella memoria con provenienza `utente`. Ciò che è scritto in un documento del progetto o in una PR è `documento` (indica quale). Tutto ciò che resta dedotto da codice e commit è `ricostruito`. Una voce che mescola fonti si divide, oppure prende la provenienza meno affidabile. **Non presentare mai un'ipotesi come un fatto**: nelle decisioni ricostruite scrivi "probabilmente", oppure "motivo non noto".

## Passo 6 — Creare la memoria e collegare l'agente

1. Chiedi all'utente se vuole aggiungere al `CLAUDE.md` del repo la sezione che dice all'agente di leggere la memoria prima di lavorare e di chiudere con `/pullmino-wrap`. In un repo pubblico chiedi anche se va bene che quella sezione sia pubblica.
2. Crea la memoria (config e registro) con i valori confermati al passo 1:
   ```
   pullmino init --yes --name "<nome>" --description "<descrizione>" --deploy "<dove gira>" --mode <public|private> [--claude-md]
   ```
   Aggiungi `--claude-md` solo se l'utente ha detto sì: il comando aggiunge la sezione giusta per la modalità scelta, senza duplicarla.
3. Se il `CLAUDE.md` è stato modificato e va committato, fallo **adesso**, prima di scrivere i contenuti, con un commit a sé:
   ```
   git add CLAUDE.md && git commit -m "Collega la memoria PullMino in CLAUDE.md" -- CLAUDE.md
   ```
   Così la voce più recente del diario registra un HEAD che comprende già questo commit.

## Passo 7 — Scrivere i contenuti

1. Prepara un file YAML fuori dal repo (es. `/tmp/pullmino-ops.yml`) con sei operazioni `create`, una per file, partendo dai modelli in `~/.claude/skills/pullmino-bootstrap/templates/`. Sostituisci tutti i segnaposto `{{…}}`; togli le sezioni che per questo progetto non hanno senso invece di lasciarle vuote. Rispetta le lunghezze massime di `FORMAT.md`. Nelle ancore non scrivere l'hash.
2. Prova: `pullmino apply /tmp/pullmino-ops.yml --dry-run`. Correggi le operazioni scartate.
3. Applica: `pullmino apply /tmp/pullmino-ops.yml --commit "bootstrap della memoria"`.
   - In modalità `public` il comando committa i soli file della memoria, senza push. Se il repo lavora per branch e pull request, crea prima il branch e segui quell'abitudine.
   - In modalità `private` non committa nulla.
4. Controlla con `pullmino check`:
   - errori (file citati che non esistono, id duplicati): correggili con operazioni `replace` e riapplica;
   - file citati ma non versionati: il testo deve dire che non sono committati, e non devono stare tra i file "da leggere per primi";
   - deve risultare "0 commit" da coprire.

## Chiusura

Riassumi in poche righe: dove sta la memoria (`pullmino status`), quante voci sono `ricostruito` e andrebbero confermate, quali file citati non sono versionati, quali domande sono rimaste senza risposta. Suggerisci di provare `/pullmino-tour`.
