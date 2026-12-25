# pullmino – Diario

Dalla voce più recente alla più vecchia. Una voce per sessione di lavoro.

## 2026-12-25 · Verifica prima della promozione, avviso sui repo pubblici e test automatici
<!-- pm:entry head=f76a359 source=sessione hash=ee44b25c -->
- Controllato se il progetto è pronto per essere promosso: installazione da zero seguendo il README su un clone pulito, sito, segreti nella storia git. Nessun blocco; la mancanza più importante è una demo che mostri il tour.
- `pullmino init` senza `--mode` mette la memoria nel repo: ora avvisa se il repo è, o potrebbe essere, pubblico, perché qualcuno potrebbe pubblicare appunti personali senza saperlo. La visibilità si chiede a `gh`; nella procedura guidata, su un repo pubblico la scelta proposta è `private` (`src/commands/init.ts`, `src/cli.ts`). Il valore predefinito resta `public`.
- `pullmino install-hooks` è entrato nei passi di installazione di README e sito: prima chi installava non avrebbe avuto l'avviso delle sessioni senza wrap. Tolte le sigle delle milestone, che a un estraneo non dicono nulla; dichiarato che Windows non è stato provato.
- Aggiunti i test automatici su GitHub (`.github/workflows/ci.yml`), passati alla prima esecuzione, e l'immagine per le anteprime social (`docs/assets/social.png`), caricata anche nelle impostazioni del repo.
- Emerso che un pacchetto npm sarebbe incompleto, per via dei link simbolici tra le skill: annotato tra le zone fragili.
- Riviste le prove sul campo: bootstrap attraverso la CLI e wrap con contenuto risultano fatti su altri progetti, e lì `pullmino check` non dà errori. L'utente conferma che i tour fatti gli sono serviti, ma nessuno è avvenuto dopo una settimana piena di pausa: il più vicino, il 2026-12-12, dopo circa sei giorni.

## 2026-12-21 · Sito del progetto su GitHub Pages
<!-- pm:entry head=f76a359 source=ricostruito hash=8f364687 -->
- Pubblicato il sito in inglese e in italiano (`docs/index.html`, `docs/it/index.html`), convertito dal prototipo di Claude Design in pagine statiche: niente JavaScript, font e logo serviti in locale. I due README rimandano al sito.
- `homepage` in `package.json` punta al sito.
- Loghi trasparenti nell'intestazione (solo il pulmino) e in apertura (pulmino con la scritta), in WebP con PNG di riserva; favicon rigenerate dal pulmino trasparente.

## 2026-12-21 · Pubblicazione su GitHub, traduzione in inglese e sessioni riprese
<!-- pm:entry head=71e1ff6 source=sessione hash=b2421bec -->
- Preparato il repo per renderlo pubblico: licenza MIT (`LICENSE`), link al repo in `package.json`, README con installazione da `git clone` e il motivo per cui questo repo tiene la memoria in modalità `public` (D-007).
- Tolto il default di `fleet_dir`, che era un percorso fisso, (`src/core/config.ts`): andava bene solo sulla macchina dell'autore. Ora è facoltativa, la userà M3. Aggiunta in testa a `pullmino.md` una nota che la presenta come specifica iniziale, scritta per il modo di lavorare dell'autore.
- Ripulita la memoria dagli appunti personali e dai nomi degli altri progetti. Le voci vecchie del diario non si possono riscrivere con `pullmino apply`: corrette a mano, poi gli hash sono stati ricalcolati con `pullmino stamp`.
- README principale in inglese, italiano in `README.it.md`. Il README inglese avverte che i messaggi della CLI e i titoli dei modelli sono ancora in italiano.
- Storia ripartita da un solo commit firmato con l'email `noreply` di GitHub, poi repo reso pubblico (D-010). Il diario cita commit che non esistono più: `pullmino status` ripiega sulla data, come previsto.
- Aggiunto il logo nel README (`assets/logo.png`), con una variante per il tema scuro (`assets/logo-dark.png`) in cui i testi blu notte sono schiariti: se il logo cambia, la variante va rifatta.
- Unendo due commit della memoria già registrati, la voce del diario puntava a un commit sparito e `pullmino status` ripiegava sulla data: corretto riapplicando la voce con `journal-update`, che registra l'HEAD attuale. È una debolezza dello strumento (vedi le idee in `NEXT.md`).
- Tradotti in inglese la CLI (messaggi, help, errori, codici JSON di `check`), le skill e `skills/_shared/FORMAT.md` (D-011). Il lavoro è stato fatto in una copia separata del repo, perché le skill installate sono link alla cartella del repo e quelle in uso non dovevano cambiare a metà.
- Nuovo `src/memory/lang.ts`: briefing del tour, titolo delle voci compattate e sezione del `CLAUDE.md` seguono la lingua della memoria (`en` o `it`). I modelli sono divisi in `skills/_shared/templates/en/` e `skills/_shared/templates/it/`.
- Emerso durante la traduzione: il tour leggeva in `HOTSPOTS.md` le etichette italiane "Dove:" e "Attenzione a:", e `init` cercava solo l'intestazione italiana nel `CLAUDE.md`. Ora riconoscono entrambe le lingue.
- Test tradotti, più sei test di compatibilità con le memorie in italiano; il flusso completo di `test/flow.test.ts` gira con i modelli di tutte e due le lingue.
- Rigenerato `package-lock.json` con `npm install --package-lock-only`: mancavano `@emnapi/core` e `@emnapi/runtime`, per questo `npm ci` falliva. Nessuna dipendenza diretta ha cambiato versione; verificato con `npm ci`, build e test su un clone pulito.
- Il commit del lock è stato fatto in questa sessione, ma `pullmino context wrap` lo ha messo tra quelli fatti fuori: tra il commit e il wrap la conversazione è stata chiusa e ripresa con lo stesso id. Lo stato locale registra la sessione come iniziata alla ripresa, con l'HEAD di quel momento: la chiusura l'aveva tolta, quindi la ripresa non ha trovato un inizio da conservare.
- Corretta la causa: alla chiusura di una sessione l'hook ne cancellava il record, quindi alla ripresa l'inizio veniva annotato di nuovo all'HEAD del momento. Ora il record resta, segnato come chiuso; la ripresa conserva l'inizio e toglie la sessione da quelle chiuse senza wrap (`src/core/sessionLog.ts`). Le sessioni sono dimenticate dopo 30 giorni senza attività, contati dall'ultima chiusura invece che dall'inizio. Due test nuovi in `test/session.test.ts`.
- Provati in sessioni vere, su un branch poi cancellato: un commit fatto fuori da Claude Code finisce tra quelli fatti fuori, la chiusura senza wrap viene segnalata da `pullmino status`, e alla ripresa la sessione conserva il suo inizio.
- La prova ha mostrato un difetto della correzione: alla ripresa l'hook di inizio sessione leggeva lo stato prima di registrare la sessione, e il messaggio la contava ancora tra quelle chiuse senza wrap. Corretto in `src/commands/hook.ts`, con un controllo del messaggio nel test della ripresa.

## 2026-11-16 · Hook di inizio sessione verificato e titolo di stamp --commit corretto
<!-- pm:entry head=6de40c3 source=sessione hash=cd59f71f -->
- Fatto il punto sul piano: M0, M1 e M2 hanno il codice ma nessuna è chiusa secondo il suo criterio, perché mancano le prove sul campo.
- Verificato che l'hook di inizio sessione gira in una sessione vera: questa sessione era nello stato locale (`~/.pullmino/local/154159.json`) con l'id della trascrizione e con l'HEAD di partenza giusto. Le sessioni del 15 non ci sono, ed è corretto: gli hook sono stati installati durante una di quelle.
- Aggiornato `.pullmino/NEXT.md` fuori da un wrap, su richiesta dell'utente, con `pullmino apply` e poi `pullmino stamp --commit`. È emerso un difetto: il commit prendeva il titolo fisso "stamp: hash aggiunti alle sezioni" anche se non c'erano hash nuovi.
- Corretto: il titolo predefinito resta quello dello stamp solo se il diff contiene ancore che prima erano senza hash, altrimenti è "memoria aggiornata"; `--commit` accetta anche un titolo facoltativo (`src/commands/misc.ts`, `src/cli.ts`, due test in `test/commands.test.ts`). Riscritto il messaggio del commit sbagliato, che non era ancora sul remoto.
- Al wrap, `pullmino context wrap` ha messo il commit della correzione sotto "Di questa sessione" e nessuno sotto "Fatti fuori": la divisione funziona per i commit della sessione. Non è ancora stata vista con un commit fatto davvero fuori.

## 2026-11-15 · M1 committata e provata, poi M2
<!-- pm:entry head=164b275 source=sessione hash=b66d071c -->
- Ripreso il lavoro con M1 scritta ma non committata. Un test falliva per un'asserzione sbagliata, non per il codice: contava anche la riga vuota che separa due voci del diario (`test/flow.test.ts`).
- Riscritto il `README.md`, fermo a M0. Committata M1.
- Lanciato `pullmino stamp` su questa memoria: 26 sezioni hanno ora l'hash, quindi le modifiche manuali sono protette.
- Primo wrap reale attraverso `pullmino apply`. È emerso un conflitto tra due regole: `check` dava errore perché la voce di diario del 14 cita lo script cancellato, ma le voci di altre sessioni non si modificano. Scelto di correggere il codice: i file spariti citati nel diario non sono più segnalati (`src/commands/status.ts`, regola aggiunta in `skills/_shared/FORMAT.md`). Scartato riscrivere la voce vecchia con `--force journal`.
- Aggiornate le sezioni della memoria che descrivevano M0. Eliminate due zone fragili risolte da M1, con conferma dell'utente.
- Prima prova della CLI su un altro repo. Il wrap non aveva nulla da registrare e si è fermato senza scrivere voci vuote, come previsto. `pullmino stamp` invece lasciava i file della memoria modificati e non committati, e senza un wrap restavano così.
- Aggiunta l'opzione `--commit` a `pullmino stamp`: un commit marcato `[pullmino]` con i soli file della memoria, anche se lo stamp era già stato fatto (`src/commands/misc.ts`, `src/cli.ts`). Scartato il commit a mano dei sei file: il problema si ripresenta su ogni memoria nata con M0.
- Lanciato `pullmino stamp --commit` anche su un terzo progetto: 31 sezioni. Ora tutte e tre le memorie registrate hanno l'hash nelle ancore, quindi la protezione delle modifiche manuali è attiva ovunque.
- Corretto `.pullmino/NEXT.md`: diceva che il tour non aveva mai girato su un progetto vero, ma su un altro progetto c'era una visita registrata il 14. L'utente ha confermato che era un tour vero.
- Scritta M2 (ciclo di sessione), per scelta dell'utente prima di finire le prove sul campo di M1. Hook di inizio e fine sessione che segnalano le sessioni chiuse senza wrap (`src/commands/hook.ts`, `src/core/sessionLog.ts`); il contesto del wrap divide i commit della sessione da quelli fatti fuori e propone indizi di decisioni e mesi da compattare (`src/commands/context.ts`, `src/commands/hints.ts`); operazione `journal-compact` (`src/memory/ops.ts`); `pullmino wrap --auto` (`src/commands/wrap.ts`). Vedi D-008 e D-009.
- Il wrap automatico è stato provato davvero in un repo temporaneo. La prima prova ha mostrato che il motivo scritto nel corpo di un messaggio di commit andava perso: ora il contesto riporta sempre il corpo dei messaggi.
- Installati gli hook nelle impostazioni globali di Claude Code con `pullmino install-hooks`. Valgono dalle prossime sessioni: in una sessione vera non sono ancora stati visti girare.

## 2026-11-14 · Scritta la CLI di M1
<!-- pm:entry head=35ef548 source=ricostruito hash=0a52b79b -->
- Ricostruito dal codice trovato non committato all'inizio della sessione del 15: la sessione in cui è stato scritto non è nota a chi scrive questa voce.
- Scritta la CLI in TypeScript sotto `src/`: comandi `init`, `status`, `check`, `tour`, `context`, `apply`, `stamp`, `sessions`, `install-skills` (`src/cli.ts`, `src/commands/`).
- Motore delle operazioni con ancore e hash (`src/memory/ops.ts`, `src/memory/sections.ts`), filtro dei segreti (`src/safety/secrets.ts`), commit della memoria rifiutato senza autore git (`src/git/commitMemory.ts`).
- Le tre skill e `skills/_shared/FORMAT.md` riscritti per usare `pullmino context` e `pullmino apply`. Rimosso lo script di M0, pm.mjs.
- `.pullmino/NEXT.md` diceva di iniziare M1 solo dopo la prova di M0 sul campo. Motivo dell'anticipo: non noto.

## 2026-11-14 · Dall'idea alla rev. 3, alle skill di M0 e alla prima prova reale
<!-- pm:entry head=11b6871 source=sessione hash=69073214 -->
- Sintetizzata l'idea e scritto un primo piano; discussi più progetti, repo open source, storia git della memoria e dashboard. Ne è uscita la rev. 2 di `pullmino.md`.
- Revisione critica della rev. 2: il perché non sta nei diff, due scrittori sugli stessi file, stato versionato fragile, troppa complessità prima di una prova di valore. Ne è uscita la rev. 3 (vedi D-001…D-004, D-006).
- Realizzata M0: modelli dei sei file, regole comuni in `skills/_shared/FORMAT.md`, tre skill (bootstrap, wrap, tour) e lo script `skills/_shared/pm.mjs`.
- Script provato su repo temporanei: commit da coprire, ripiego sulla data dopo una riscrittura della storia, riferimenti rotti, modifiche manuali, nomi duplicati, lettura delle trascrizioni.
- Primo commit e push su GitHub (repo privato downlevel-pullmino). La memoria ha un commit suo, marcato `[pullmino]`, separato da quello del progetto: così lo script non la considera modificata a mano.
- Deciso di lasciare la memoria nel repo e di scriverla come se potesse diventare pubblica (D-007).
- Primo uso reale di `/pullmino-wrap`, su PullMino stesso. È emerso che la skill non dice cosa fare al secondo wrap nella stessa sessione: qui è stata aggiornata questa voce invece di crearne una nuova.
- Corretta la skill di conseguenza: la regola per il secondo wrap è ora in `skills/pullmino-wrap/SKILL.md` e in `skills/_shared/FORMAT.md`. Questo aggiornamento della voce è la sua prima applicazione.
- Primo bootstrap reale, lanciato dall'utente su un altro suo progetto. Verificato contro il repo: nessuna affermazione falsa, riferimenti validi, commit limitato ai file di memoria. Ne sono uscite cinque correzioni: collegamento del `CLAUDE.md` prima di scrivere la memoria (restava un commit da coprire), provenienza `documento`, segnalazione dei file citati ma non versionati in `skills/_shared/pm.mjs`, `deploy` come testo libero, regola di non duplicare i documenti già presenti nel progetto (`skills/pullmino-bootstrap/SKILL.md`, `skills/_shared/FORMAT.md`).
- Secondo bootstrap reale, su un progetto fermo da nove mesi e senza trascrizioni delle sessioni di allora. Verificato contro il repo: nessuna affermazione falsa, 71 commit compressi in 6 voci, un bug reale individuato e confermato dall'utente. Le correzioni del primo bootstrap hanno funzionato: zero commit da coprire alla chiusura, provenienza `documento` usata con la fonte indicata, nessuna motivazione inventata.
- Emerso che sulla macchina di sviluppo il nome dell'autore git non era configurato: i commit della memoria risultavano firmati con l'utente di sistema. Corretto l'autore dei commit non ancora pushati e impostato il nome a livello globale. L'avviso nelle skill è rinviato a M1 per scelta dell'utente (annotato in `pullmino.md`, roadmap M1).
- `/pullmino-tour` non è ancora stato provato. Resta da capire se i testi prodotti dal bootstrap sono abbastanza leggeri da leggere: lo dirà il primo tour dopo una pausa.
