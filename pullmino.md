# PullMino 🚐

> Il pulmino che ti riporta dentro i tuoi progetti.

PullMino tiene una **memoria viva** di ogni progetto software: cosa fa, come è costruito, perché è fatto così e dove eri rimasto. Serve soprattutto per i progetti sviluppati con l'AI ("vibecoding"), dove il codice cresce più in fretta della comprensione di chi lo possiede.

> **Nota.** Questa è la specifica di progetto, scritta in prima persona per il mio modo di lavorare (una VPS, Claude Code, progetti su GitHub). Racconta il progetto com'era all'avvio: lo stato attuale è nel [`README.it.md`](README.it.md), le decisioni prese strada facendo in [`.pullmino/DECISIONS.md`](.pullmino/DECISIONS.md).

> **Revisione 3 – 2026-11-14.** Dopo la revisione critica della rev. 2. Cambi principali:
> - il lavoro "intelligente" lo fa **l'agente in sessione** (skill di Claude Code), non un'API a pagamento;
> - la memoria si scrive in **un solo momento**, il `wrap` di fine sessione (un commit per sessione);
> - niente hook git, niente `commit_mode`, niente stato di sync versionato;
> - si parte da una **prova di valore (M0)** fatta solo di skill, prima di scrivere la CLI;
> - modalità `split` rinviata a M4.
>
> Lo storico delle decisioni è in §12.

---

## 1. Il problema

- Sviluppo molti progetti con l'aiuto dell'AI (open source e personali).
- Il codice lo scrive in gran parte l'AI, quindi non mi costruisco mai un modello mentale solido del progetto.
- Quando ci rimetto mano dopo settimane o mesi, non ricordo l'architettura, le scelte fatte, cosa era rimasto a metà, cosa è fragile.
- Ho la sensazione di **perdere il controllo** di quello che ho costruito.

Il codice dice *cosa* fa il sistema. Manca il *perché*, e manca una mappa pensata per un essere umano.

## 2. Obiettivo

1. **Catturare** a fine sessione le decisioni e l'evoluzione del progetto, dalla fonte che le conosce davvero: l'agente che ha appena fatto il lavoro.
2. **Mantenere** una documentazione sintetica, aggiornata e **verificabile**, pensata per un umano.
3. **Riportarmi dentro** un progetto in pochi minuti dopo un periodo di pausa.
4. **Darmi una vista d'insieme** su tutti i miei progetti, anche visuale (dashboard).
5. **Allenare la comprensione**, non solo documentare (mini-quiz al rientro).

## 3. Contesto d'uso (vincoli reali)

- Sviluppo **tutto su una VPS Linux**, in sessioni di **Claude Code** nel terminale.
- I progetti stanno tutti in una cartella (sulla mia macchina **`/opt/apps`**): è la `fleet_dir` della flotta.
- Tutti i progetti sono su **GitHub**. Alcuni repo sono **pubblici** (open source), altri **privati**.
- Hosting: alcuni progetti sulla **VPS** stessa, altri su **Vercel**.
- Lavoro da solo: niente database, niente servizi aggiuntivi.
- Ambiente disponibile: Node 24, npm 11, git 2.43.

## 4. Non-obiettivi

- Non è un generatore di siti di documentazione (tipo Docusaurus).
- Non sostituisce il README pubblico del progetto.
- Non richiede una chiave API: il motore di default è l'agente in sessione (§7). L'API è un'opzione futura.
- La dashboard non è esposta su internet: locale alla VPS, raggiunta via tunnel SSH.

---

## 5. Concetti chiave

### 5.1 La memoria del progetto

Sei file markdown, brevi e scritti per un umano:

```
.pullmino/
├── config.yml        # configurazione del progetto (nome, id, lingua, deploy, modalità)
├── OVERVIEW.md       # cos'è il progetto, a cosa serve, stack, come si avvia, dove gira
├── ARCHITECTURE.md   # moduli, flussi principali, dipendenze esterne, dove sta la logica importante
├── DECISIONS.md      # registro delle decisioni: contesto, scelta, alternative scartate
├── JOURNAL.md        # diario cronologico per sessione, con l'intervallo di commit coperto
├── NEXT.md           # dove sono rimasto, cosa manca, cosa non funziona, idee
└── HOTSPOTS.md       # zone fragili, hack, debiti tecnici, parti "che nessuno ha capito"
```

Regole:
- **Sintesi**: ogni file resta leggibile in pochi minuti (soglie di lunghezza; le voci vecchie del diario si riassumono per mese).
- **Aggiornamento incrementale**: modifiche per sezione, mai riscritture integrali.
- **Riferimenti concreti**: ogni affermazione importante cita file del repo (percorsi reali, verificabili da `pullmino check`).
- **Provenienza dichiarata**: ogni voce di `DECISIONS.md` e del diario indica da dove viene l'informazione:
  - `sessione`: detta o decisa durante la sessione di lavoro (affidabile);
  - `utente`: scritta o confermata dall'utente (affidabile);
  - `documento`: scritto in un documento del progetto o in una PR (buona, ma può essere invecchiata);
  - `ricostruito`: dedotto a posteriori da codice e storia git (ipotesi, da confermare).
- **Markdown puro**: leggibile anche senza PullMino (`cat`, GitHub, editor). Lingua configurabile (default: italiano).

### 5.2 Ancore e protezione delle modifiche manuali

- Ogni sezione gestita ha un'**ancora stabile** in un commento, con l'hash del contenuto scritto dall'AI:
  `<!-- pm:id=auth hash=3fa9c1 -->`
- Le patch puntano all'**id**, non al titolo: rinominare un titolo non rompe nulla.
- **Protezione automatica**: se l'hash non corrisponde più al contenuto, la sezione è stata modificata a mano. Da quel momento l'AI non la sovrascrive: può solo proporre la modifica, che l'utente accetta o rifiuta.
- Resta disponibile il marcatore esplicito `<!-- pullmino:manual -->` per blindare una sezione.
- **In M0** (solo skill) le ancore hanno solo l'id, senza hash. La protezione si basa su git: un file di memoria è "toccato a mano" se ha modifiche non committate o se il suo ultimo commit non è marcato `[pullmino]`. Vale quindi solo in modalità `public`. Hash e garanzie complete arrivano in M1 con `pullmino apply`.

### 5.3 Modalità di visibilità

| Modalità | Dove sta la memoria | Uso tipico |
|---|---|---|
| `public` | `.pullmino/` nel repo (finisce su GitHub) | repo privati |
| `private` | `~/.pullmino/vault/<id-progetto>/`, fuori dal repo | **repo pubblici / open source** |

- `init` rileva la visibilità del remote (tramite `gh`) e propone `private` per i repo pubblici.
- Il vault è indicizzato per **id** (salvato in config), non per nome: rinominare o spostare un progetto non rompe il collegamento.
- **M4**: modalità `split` (file condivisibili nel repo, appunti personali nel vault) e vault versionato su un repo GitHub privato. Vincoli già fissati per `split`:
  - `HOTSPOTS.md` non è mai pubblico (sarebbe un elenco di punti deboli offerto a chiunque);
  - la generazione dei file pubblici **non riceve mai in input** i file privati (garanzia strutturale, non una regola nel prompt).

### 5.4 Stato

- **Nel repo non c'è stato tecnico**: solo config e memoria. Nessun `state.json` versionato.
- **Ultimo commit coperto**: ricavato dall'ultima voce di `JOURNAL.md` (ogni voce registra l'intervallo di commit). Se quel commit non è più un antenato di HEAD (rebase, amend, squash), si ripiega su merge-base e poi sulla data.
- **Freschezza della memoria**: calcolata al volo da git (commit successivi all'ultimo coperto). Non servono hook per saperlo.
- **Stato locale** (`~/.pullmino/local/<id>.json`, mai pushato): ultima visita (`tour`), sessioni chiuse senza `wrap`, cache.

### 5.5 Flotta e registro

- **Registro**: `~/.pullmino/projects.json` (id, nome, percorso, remote, modalità), aggiornato da `init`.
- La flotta è l'unione del registro e dei repo sotto `fleet_dir` (config globale) che hanno una memoria.

---

## 6. Architettura: due livelli

PullMino è diviso in due parti con compiti netti.

| Livello | Cosa fa | LLM? |
|---|---|---|
| **Skill di Claude Code** | capire, riassumere, intervistare, scrivere la memoria | sì, l'agente in sessione |
| **CLI `pullmino`** | stato, validazione, applicazione sicura delle patch, flotta, dashboard | no, deterministica |

Il contratto tra i due (da M1):
- `pullmino context <wrap|bootstrap>` prepara per l'agente i dati già filtrati (commit non coperti, diff senza lockfile/binari/diff enormi, segreti oscurati);
- `pullmino apply` riceve dall'agente una lista di operazioni e le applica con tutte le garanzie (ancore, hash, atomicità, `--dry-run`).

Formato delle operazioni:
```json
[{ "file": "HOTSPOTS.md", "id": "auth", "op": "replace", "content": "...", "source": "sessione" },
 { "file": "JOURNAL.md", "id": null, "op": "append", "content": "...", "commits": "a1b2c3..d4e5f6" }]
```
Operazioni: `create`, `replace`, `append`, `delete` (solo con conferma). Un'operazione su un id inesistente o su una sezione protetta viene scartata e segnalata. Le operazioni valide si applicano tutte insieme o nessuna.

### 6.1 Le skill

**`/pullmino-bootstrap`** – prima memoria di un progetto, anche già esistente (§6.3).

**`/pullmino-wrap`** – fine sessione. **È l'unico momento in cui la memoria viene scritta.**
- Riassume la sessione usando ciò che l'agente sa (conversazione, scelte fatte, alternative scartate) più i commit non ancora coperti e il diff non committato.
- Fa 3 domande rapide e facoltative: *Dove sei arrivato? Cosa manca? Cosa non funziona?*
- Aggiorna `JOURNAL.md` e `NEXT.md`; se serve `ARCHITECTURE.md`, `HOTSPOTS.md`, `OVERVIEW.md`; propone le nuove voci di `DECISIONS.md`.
- Chiude con **un solo commit** della memoria, marcato `[pullmino]` (in modalità `private` nessun commit nel repo).
- Se ci sono commit non coperti fatti fuori sessione, li recupera: quelle voci sono marcate `ricostruito`.

**`/pullmino-tour`** – il giro di rientro (in M0 come skill; da M1 anche comando CLI offline).

**`/pullmino-ask`** (M3) – domande sul progetto: memoria + ricerca nel codice, citando file e righe. Niente embedding.

### 6.2 I comandi della CLI (da M1)

Opzioni globali: `-C <percorso>` / `-p <nome>` per agire su un altro progetto; `--json` su tutti i comandi di lettura; `--dry-run` su quelli che scrivono.

| Comando | Cosa fa |
|---|---|
| `init` | crea memoria e config, registra il progetto, propone la modalità, aggiunge (con conferma) la sezione nel `CLAUDE.md` |
| `status` | memoria aggiornata o no (commit non coperti), modalità, ultima sessione, ultima visita |
| `check` | **verifica della memoria**: i file citati esistono ancora? quali sezioni non sono state toccate da N commit sulla loro area? ancore e formato validi? |
| `tour` | briefing di rientro, composto dai file **senza LLM**: istantaneo e gratuito |
| `context` | prepara i dati filtrati per le skill |
| `apply` | applica in sicurezza le operazioni prodotte dalle skill |
| `fleet` (M3) | vista d'insieme della flotta, ordinabile per data o trascuratezza |
| `dashboard` (M3) | dashboard web locale (§8.4) |
| `quiz` (M3/M4) | domande sul progetto; una mini-domanda anche a fine `tour` |

Il `tour` stampa:
1. **In breve**: cos'è il progetto e come si avvia.
2. **Come è fatto**: la mappa essenziale.
3. **Dove eri rimasto**: `NEXT.md` + ultime voci del diario.
4. **Cosa è cambiato dall'ultima visita**: commit successivi all'ultimo `tour`; se ci sono commit non coperti lo segnala e suggerisce un `wrap` di recupero.
5. **Attenzione a**: i punti fragili.
6. **Da leggere per primi**: 3–5 file chiave, con il motivo.

Opzioni: `--short` (solo 1 e 3), `--since <data|commit>`.

### 6.3 Bootstrap su un repo già esistente

PullMino si applica anche a progetti già fatti. Cosa si riesce a ricostruire:

| Cosa | Da dove | Affidabilità |
|---|---|---|
| Cos'è, stack, come si avvia, architettura | codice, manifest, README, config di deploy | alta |
| Zone fragili | TODO/FIXME, file enormi, file modificati di continuo, codice senza test | buona |
| Storia del progetto | `git log` (messaggi + statistiche), raggruppata per fasi/mesi | buona, dipende dalla qualità dei messaggi di commit |
| Perché delle scelte | messaggi di commit, PR e issue (`gh`), commenti, documenti, `CLAUDE.md`, trascrizioni delle sessioni Claude Code se ancora presenti sulla VPS | **parziale**: sono ipotesi |
| Dove ero rimasto | TODO, issue aperte, branch non uniti, modifiche non committate | parziale |

Come funziona:
1. **Scansione** del repo: struttura, manifest, file principali. Su repo grandi: riassunti gerarchici (file → cartella → progetto).
2. **Storia**: si leggono tutti i messaggi di commit e le statistiche, ma i diff solo dei commit chiave (non tutta la storia riga per riga). Il diario retroattivo è **compresso per fasi**, non una voce per commit.
3. **Tutto ciò che è dedotto è marcato `ricostruito`**. Nessuna motivazione inventata viene presentata come fatto.
4. **Intervista finale**: l'agente elenca i buchi e fa domande mirate (*"perché sei passato da X a Y a marzo?"*, *"questo modulo è ancora usato?"*). Le risposte diventano voci con provenienza `utente`. È il passaggio che trasforma una ricostruzione plausibile in memoria vera.
5. Prima di scrivere, mostra un'anteprima e chiede conferma.

---

## 7. Motore LLM e integrazione con Claude Code

- **Motore di default: l'agente in sessione.** Le skill girano dentro Claude Code: nessuna chiave API, nessuna stima di costo, e soprattutto l'agente conosce il *perché* di ciò che ha appena fatto.
- **Fuori sessione**: la CLI può lanciare una skill in modo non interattivo con `claude -p` (es. un `wrap` di recupero). Da verificare limiti e consumi sul piano in uso (§11).
- **API Anthropic**: motore alternativo opzionale, non prima di M4. Il codice tiene comunque un'interfaccia `Engine` per non precludere la strada.
- **`CLAUDE.md`**: `init` aggiunge (con conferma) una sezione tipo:
  > Prima di lavorare leggi la memoria del progetto (`pullmino tour --short`, oppure `.pullmino/OVERVIEW.md`, `ARCHITECTURE.md`, `NEXT.md`). Non modificare i file di memoria durante il lavoro: a fine sessione, se hai fatto modifiche, esegui `/pullmino-wrap`.

  Un solo scrittore, in un solo momento: così non ci sono conflitti né modifiche a sorpresa nel working tree.
- **Rete di sicurezza (M2)**: un hook di fine sessione di Claude Code annota nello stato locale le sessioni chiuse con commit ma senza `wrap`; `status`, `tour` e `fleet` lo segnalano.
- **M4**: server MCP per esporre `tour` / `ask` / `wrap` all'agente.

---

## 8. Requisiti tecnici

### 8.1 Stack della CLI
- **TypeScript + Node.js** (≥ 22), ESM, build con `tsup`, pacchetto npm globale.
- CLI: `commander`; prompt: `@inquirer/prompts`; git: binario di sistema via `execa`; config: `yaml` + `zod`; output: `picocolors` + `marked-terminal`.
- Dashboard: `hono` + pagine renderizzate lato server + `htmx`. Nessuna build frontend separata.
- Test: Vitest, su repo git reali creati in cartelle temporanee. La CLI è deterministica, quindi testabile senza alcun LLM.

### 8.2 Sicurezza e privacy
- **La storia git è per sempre**: ciò che viene pushato resta leggibile anche se poi cancellato.
- **Filtro dei segreti** in `context` (prima che i dati arrivino all'agente) e in `apply` (prima di salvare): chiavi AWS/GitHub/Anthropic/OpenAI/Stripe, JWT, chiavi PEM, valori da `.env`. I match diventano `[REDACTED]` e vengono segnalati. Se `gitleaks` è installato, viene usato in aggiunta.
- I file `.env*` non vengono mai letti per la memoria.
- `ignore` in `config.yml`, in aggiunta a `.gitignore`.
- Repo pubblici: modalità `private` di default.

### 8.3 Configurazione

```
~/.pullmino/
├── config.yml        # config globale
├── projects.json     # registro dei progetti
├── local/            # stato locale per progetto, mai pushato
└── vault/            # memoria dei progetti in modalità private
```

Config di progetto:
```yaml
id: 7c1e0b            # generato da init, stabile
name: mio-progetto
language: it
deploy: vercel        # testo libero: vps, vercel, raspberry, locale…
memory:
  mode: public        # public | private   (split in M4)
ignore:
  - "dist/**"
  - "**/*.lock"
```

Config globale:
```yaml
fleet_dir: ~/progetti     # facoltativa: cartella dei progetti della flotta
language: it
engine: agent         # agent | api (futuro)
dashboard:
  port: 4400
```

### 8.4 Dashboard web locale (M3)
- Nessun database: legge registro, memoria (repo + vault), stato locale e git con gli stessi moduli della CLI.
- In ascolto **solo su `127.0.0.1`**, raggiunta con `ssh -L 4400:localhost:4400 <vps>`. Rifiuta altri indirizzi salvo `--unsafe-bind`. Controlla l'header `Host` (protezione da DNS rebinding).
- **Pagina flotta**: progetti con deploy, visibilità, ultimo commit, freschezza della memoria, voci NEXT aperte, esito di `check`; ordinamento e filtri.
- **Pagina progetto**: overview, architettura, NEXT come checklist, timeline del diario, decisioni (con provenienza), hotspot, link a GitHub e produzione.
- M3 sola lettura; azioni e diagrammi in M4.

### 8.5 Struttura del repository
```
pullmino/
├── skills/                # le skill di Claude Code (M0): bootstrap, wrap, tour, poi ask
│   └── pullmino-*/SKILL.md
├── templates/             # modelli dei 6 file di memoria, con ancore
├── src/                   # la CLI (da M1)
│   ├── cli.ts
│   ├── commands/          # init, status, check, tour, context, apply, fleet, dashboard
│   ├── core/              # config, registro, stato locale, percorsi/vault
│   ├── memory/            # parser, ancore, hash, applicazione patch, validazione
│   ├── git/               # log, diff, filtri, ultimo commit coperto
│   ├── safety/            # segreti, ignore
│   ├── dashboard/
│   └── ui/                # rendering terminale, i18n it/en
├── test/
├── .pullmino/             # dogfooding
└── README.md
```
Le skill si installano in `~/.claude/skills/` (in M0 con un link simbolico, da M1 con `pullmino install-skills`).

---

## 9. Roadmap

### M0 – Prova di valore (pochi giorni, quasi zero codice)
- Modelli dei 6 file di memoria (formato, ancore, provenienza).
- Tre skill: `/pullmino-bootstrap`, `/pullmino-wrap`, `/pullmino-tour`.
- Uso reale su 2–3 repo esistenti, più PullMino stesso.

**Fatto quando:** dopo almeno una settimana di pausa da un progetto, il tour mi rimette operativo in meno di 5 minuti. Se non succede, si corregge il formato prima di costruire altro.

### M1 – Nucleo deterministico
- CLI: `init`, `status`, `check`, `tour` offline, `context`, `apply`.
- Registro, stato locale, modalità `public` / `private`, motore patch con ancore e hash, filtro segreti.
- Le skill di M0 passano a usare `context` e `apply`.
- Avviso quando il nome dell'autore git non è configurato, prima di committare la memoria (emerso in M0: commit firmati "root").

**Fatto quando:** la memoria è validabile (`check`) e nessuna modifica manuale può essere sovrascritta per errore.

### M2 – Ciclo di sessione
- `wrap` rifinito: recupero dei commit fuori sessione, proposta delle decisioni, compattazione del diario.
- Hook di fine sessione di Claude Code (segnala le sessioni senza `wrap`).
- Sezione `CLAUDE.md` installata da `init`; `wrap` non interattivo via `claude -p`.

**Fatto quando:** una normale sessione di lavoro lascia la memoria aggiornata senza doverci pensare.

### M3 – La flotta
- `fleet`, dashboard in sola lettura, `/pullmino-ask`, mini-quiz a fine `tour`.
- Rilevamento automatico di deploy e visibilità.

**Fatto quando:** vedo a colpo d'occhio quali progetti sono trascurati o con memoria non aggiornata.

### M4 – Extra
- Modalità `split`, vault versionato su GitHub privato.
- Server MCP, `ask --all`, `quiz` completo, azioni e diagrammi in dashboard.
- Motore API opzionale; GitHub Action per i commit fatti da altre macchine.

---

## 10. Criteri di qualità

- PullMino non modifica mai il codice sorgente: scrive solo nella memoria e, previa conferma, nel `CLAUDE.md`.
- La memoria ha **un solo scrittore** (il `wrap`), salvo le modifiche manuali dell'utente, che sono sempre protette.
- Niente motivazioni inventate presentate come fatti: ciò che è dedotto è marcato `ricostruito`.
- Ogni riferimento a file è verificabile con `check`.
- Tutti i comandi della CLI funzionano offline e senza LLM.
- Le scritture sono atomiche: tutto o niente.
- Messaggi d'errore chiari, in italiano o inglese secondo la lingua configurata.

## 11. Domande aperte

- `claude -p` per il `wrap` non interattivo: limiti e consumi sul piano in uso? Da verificare in M2.
- Trascrizioni delle sessioni Claude Code: per quanto tempo restano sulla VPS? Determina quanto "perché" si recupera nel bootstrap dei repo esistenti.
- L'hook di fine sessione deve solo segnalare il `wrap` mancante o lanciarlo in automatico? (Proposta: solo segnalare, almeno all'inizio.)
- Repo GitHub di PullMino: pubblico o privato? Chi lo crea?
- Nome npm `pullmino` disponibile? Da verificare prima della pubblicazione.

## 12. Registro delle decisioni di design

| Data | Decisione | Motivo | Stato |
|---|---|---|---|
| 2026-11-14 | Stack TypeScript/Node per la CLI | stack proposto, già disponibile sulla VPS | valida |
| 2026-11-14 | `ask` senza embedding | meno infrastruttura | valida |
| 2026-11-14 | Registro dei progetti, `-C` / `-p`, `--json` | più progetti; base dati per la dashboard | valida |
| 2026-11-14 | Dashboard Hono + htmx, solo loopback + tunnel SSH, sola lettura in M3 | parte visuale senza esporre la memoria | valida |
| 2026-11-14 | `sync` da hook `post-commit` con API Anthropic | (rev. 2) | **sostituita** |
| 2026-11-14 | `commit_mode: next` con hook `pre-commit` | (rev. 2) | **sostituita** |
| 2026-11-14 | `state.json` versionato con `last_synced_commit` | (rev. 2) | **sostituita** |
| 2026-11-14 | Motore di default: agente in sessione (skill), API opzionale | il perché sta nella sessione, non nei diff; nessun costo API | valida (rev. 3) |
| 2026-11-14 | La memoria si scrive solo al `wrap`, un commit per sessione | un solo scrittore; niente conflitti, hook git, anti-loop, debounce | valida (rev. 3) |
| 2026-11-14 | Stato di sync ricavato dal diario + git, niente stato versionato | regge rebase/amend/branch | valida (rev. 3) |
| 2026-11-14 | Ancore con hash: protezione automatica delle modifiche manuali | il marcatore `manual` da solo si dimentica | valida (rev. 3) |
| 2026-11-14 | Provenienza (`sessione` / `utente` / `ricostruito`) | distinguere i fatti dalle ipotesi | valida (rev. 3) |
| 2026-11-14 | Comando `check` | la memoria non deve marcire in silenzio | valida (rev. 3) |
| 2026-11-14 | M0 con sole skill prima della CLI | validare il valore prima di costruire | valida (rev. 3) |
| 2026-11-14 | Solo `public` / `private`; `split` in M4 | `split` è la parte più rischiosa (fughe di informazioni) | valida (rev. 3) |
| 2026-11-14 | M0: protezione delle modifiche manuali tramite git, hash nelle ancore rinviato a M1 | senza CLI l'agente dovrebbe calcolare gli hash a mano | valida (M0) |
| 2026-11-14 | Provenienza `documento`; `deploy` come testo libero; segnalazione dei file citati ma non versionati | emerso dal primo bootstrap reale | valida (M0) |
| 2026-11-14 | M0: script di supporto `skills/_shared/pm.mjs` (Node, senza dipendenze) | stato della memoria calcolato in modo deterministico invece che dall'agente | valida (M0) |

---

## 13. Istruzioni per l'agente che implementa

1. Leggi tutto questo documento prima di iniziare.
2. Procedi **una milestone alla volta**, partendo da M0. Non anticipare funzioni delle milestone successive.
3. Da M1: test per ogni comando della CLI.
4. Usa PullMino **su se stesso** fin da M0 (dogfooding).
5. Quando un requisito è ambiguo, fai una domanda invece di scegliere da solo; registra le decisioni nuove in §12.
6. Alla fine di ogni milestone: aggiorna il README, elenca cosa è stato fatto, cosa manca e i limiti noti.
