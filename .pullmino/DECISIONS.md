# pullmino – Decisioni

Registro delle scelte importanti. Lo storico completo, comprese le scelte della rev. 2 poi sostituite, è in `pullmino.md` (§12).

## D-001 · Il lavoro con l'LLM lo fa l'agente in sessione, non un'API
<!-- pm:id=d-001 hash=7bba3439 source=sessione date=2026-11-14 -->
**Contesto:** la rev. 2 prevedeva un comando `sync` lanciato da un hook git, che chiamava l'API Anthropic sui diff.
**Scelta:** skill di Claude Code come motore di default; API solo come opzione futura.
**Alternative scartate:** API con chiave e stima dei costi. Scartata perché nei diff c'è il cosa ma non il perché, che invece l'agente in sessione conosce; e perché aggiungeva costi e gestione del budget.
**File:** `skills/pullmino-wrap/SKILL.md`

## D-002 · La memoria si scrive solo al wrap, un commit per sessione
<!-- pm:id=d-002 hash=7b691092 source=sessione date=2026-11-14 -->
**Contesto:** con sync in background e agente che scrive le decisioni c'erano due scrittori sugli stessi file.
**Scelta:** un solo scrittore (`/pullmino-wrap`) in un solo momento, con un commit marcato `[pullmino]`.
**Alternative scartate:** hook `post-commit` con debounce; `commit_mode: next` con hook `pre-commit`. Fragili con commit parziali, `--no-verify`, rebase e amend, e sporcavano il working tree durante il lavoro.
**File:** `skills/pullmino-wrap/SKILL.md`, `skills/_shared/FORMAT.md`

## D-003 · Nessuno stato tecnico versionato
<!-- pm:id=d-003 hash=41f93cd7 source=sessione date=2026-11-14 -->
**Contesto:** un `state.json` nel repo con l'ultimo commit sincronizzato va in conflitto tra branch e punta a hash che spariscono dopo un rebase.
**Scelta:** l'ultimo commit coperto si ricava dalla voce più recente del diario, con ripiego sulla data; l'ultima visita sta in `~/.pullmino/local/`.
**Alternative scartate:** `state.json` versionato.
**File:** `src/commands/status.ts` (in M0 era nello script pm.mjs, poi rimosso)

## D-004 · M0 con sole skill prima della CLI
<!-- pm:id=d-004 hash=9aaa3e4b source=sessione date=2026-11-14 -->
**Contesto:** la specifica era cresciuta molto prima di aver verificato che il rientro funzioni davvero.
**Scelta:** validare formato e utilità su repo reali con tre skill, poi costruire la CLI.
**Alternative scartate:** partire dalla CLI completa (M1 della rev. 2).
**File:** `pullmino.md`

## D-005 · Protezione delle modifiche manuali tramite git, in M0
<!-- pm:id=d-005 hash=dffc86a5 source=sessione date=2026-11-14 -->
**Contesto:** la rev. 3 prevede ancore con hash del contenuto, ma senza CLI l'agente dovrebbe calcolare e aggiornare gli hash a mano.
**Scelta:** in M0 le ancore hanno solo l'id; un file è "toccato a mano" se ha modifiche non committate o un ultimo commit non marcato `[pullmino]`.
**Alternative scartate:** hash nelle ancore già in M0. Rinviato a M1, con `pullmino apply`.
**Stato:** superata con M1, come previsto. Ora la protezione usa l'hash nelle ancore, sezione per sezione (`src/memory/sections.ts`).
**File:** `skills/_shared/FORMAT.md`

## D-006 · Solo modalità public e private
<!-- pm:id=d-006 hash=5e758683 source=sessione date=2026-11-14 -->
**Contesto:** per i repo open source alcuni file (zone fragili, appunti) non devono finire su GitHub.
**Scelta:** `public` (memoria nel repo) e `private` (memoria in `~/.pullmino/vault/`). La modalità mista `split` è rinviata a M4.
**Alternative scartate:** `split` subito. Rinviata perché è la parte più esposta a fughe di informazioni tra file privati e pubblici.
**File:** `skills/pullmino-bootstrap/SKILL.md`

## D-007 · La memoria di PullMino resta nel repo, scritta come se fosse pubblica
<!-- pm:id=d-007 hash=da3f1444 source=sessione date=2026-11-14 -->
**Contesto:** il repo è privato ma potrebbe diventare pubblico, e la storia git non si cancella: tutto ciò che passa dalla memoria resterebbe leggibile.
**Scelta:** modalità `public`. Nella memoria niente dettagli sulla macchina di sviluppo, su altri progetti privati o appunti personali. Prima di un'eventuale pubblicazione: rileggere la storia di `.pullmino/` (se serve, pubblicare con una storia pulita) e decidere sull'email dell'autore nei commit.
**Alternative scartate:** modalità `private` (si perdono backup e storia su GitHub, e la memoria visibile è una buona dimostrazione dello strumento); passare subito all'email `noreply` di GitHub (rinviato per scelta dell'utente).
**File:** `skills/_shared/FORMAT.md`
**Stato:** attuata il 2026-12-21, vedi D-010.

## D-008 · L'inizio di ogni sessione si annota con un hook
<!-- pm:id=d-008 hash=577e2653 source=sessione date=2026-11-15 -->
**Contesto:** la specifica prevedeva solo un hook di fine sessione per segnalare le sessioni chiuse senza wrap. Ma alla fine non si sa quali commit sono nati nella sessione e quali erano già in attesa.
**Scelta:** un hook `SessionStart` annota nello stato locale l'HEAD di partenza; quello di fine sessione confronta. La stessa annotazione serve al wrap per separare i commit fatti fuori sessione, che vanno in una voce `ricostruito`.
**Alternative scartate:** solo l'hook di fine sessione, che avrebbe segnalato come "senza wrap" anche le sessioni che non hanno committato nulla, se c'erano già commit in attesa.
**File:** `src/core/sessionLog.ts`, `src/commands/hook.ts`

## D-009 · Il wrap automatico non decide nulla
<!-- pm:id=d-009 hash=adc29e85 source=sessione date=2026-11-15 -->
**Contesto:** `pullmino wrap --auto` lancia un agente senza nessuno che risponda o controlli.
**Scelta:** scrive una sola voce di diario `ricostruito`. Niente voci in `DECISIONS.md`, niente eliminazioni, compattazioni o `--force`: ciò che richiede una conferma viene annotato come "da confermare" per il prossimo wrap interattivo. L'agente può solo leggere, eseguire `pullmino` e scrivere il file delle operazioni in una cartella temporanea.
**Alternative scartate:** lanciare `claude` con tutti i permessi; far proporre e applicare le decisioni anche in automatico.
**File:** `src/commands/wrap.ts`, `skills/pullmino-wrap/SKILL.md`

## D-010 · PullMino pubblico su GitHub, senza npm
<!-- pm:id=d-010 hash=bd66ae78 source=sessione date=2026-12-21 -->
**Contesto:** il progetto è usabile e la sua memoria era già scritta come se fosse pubblica (D-007).
**Scelta:** repo pubblico su GitHub con licenza MIT. Storia ripartita da un solo commit, così le versioni vecchie della memoria non restano leggibili. Commit firmati con l'email `noreply` di GitHub. README principale in inglese, perché il pubblico è internazionale, con la versione italiana in `README.it.md`. Non è pubblicato su npm: si installa dal repo, e `"private": true` in `package.json` evita pubblicazioni per sbaglio.
**Alternative scartate:** memoria in modalità `private` (si perdono il backup e l'esempio visibile, vedi D-007); tenere la storia completa (le versioni vecchie della memoria contenevano appunti personali); pubblicare su npm (non serve per ora).
**File:** `LICENSE`, `README.md`, `README.it.md`, `package.json`

## D-011 · CLI in inglese, memoria nella sua lingua
<!-- pm:id=d-011 hash=66dd5ce8 source=sessione date=2026-12-21 -->
**Contesto:** il repo è pubblico (D-010) e chi arriva da fuori trovava messaggi, skill e modelli solo in italiano.
**Scelta:** la CLI parla solo inglese. Ciò che finisce nella memoria o la descrive (modelli, briefing del tour, titolo delle voci compattate, sezione del `CLAUDE.md`) segue `language` in `config.yml`, con testi in `en` e `it` (`src/memory/lang.ts`). La lingua delle memorie nuove viene dalla config globale, altrimenti è l'inglese. Gli id delle sezioni e i valori di provenienza restano identificatori italiani, uguali in ogni lingua.
**Alternative scartate:** messaggi della CLI in due lingue (raddoppia testi e test da mantenere); tradurre anche id e provenienze (servirebbe una migrazione di tutte le memorie esistenti, senza vantaggi per chi le legge); lasciare l'italiano come lingua predefinita.
**File:** `src/memory/lang.ts`, `skills/_shared/FORMAT.md`, `skills/_shared/templates/en/NEXT.md`, `src/commands/init.ts`
