# pullmino – Zone fragili

Punti dove fare attenzione prima di mettere mano al codice.

## Riconoscimento dei riferimenti a file
<!-- pm:id=riferimenti hash=cbc3b279 -->
**Dove:** `src/memory/refs.ts`
**Problema:** i file citati sono riconosciuti con un'espressione regolare sul testo tra backtick. L'esistenza è controllata solo per i percorsi che contengono una `/`: un nome di file senza cartella non viene mai dato per rotto. Un testo tra backtick con una `/` e senza spazi (es. il nome di un repo GitHub) viene scambiato per un percorso. I file spariti citati nel diario non sono segnalati, per scelta: il diario è storia.
**Attenzione a:** nella memoria citare i file sempre con il percorso dalla radice del repo.

## Formato delle trascrizioni di Claude Code
<!-- pm:id=trascrizioni hash=736864b1 -->
**Dove:** `src/commands/sessions.ts`
**Problema:** il percorso `~/.claude/projects/<percorso-con-trattini>/` e la struttura dei file `.jsonl` non sono un'interfaccia documentata: possono cambiare con un aggiornamento di Claude Code.
**Attenzione a:** se `pullmino sessions` smette di trovare trascrizioni dopo un aggiornamento, il bootstrap perde la sua fonte migliore per il "perché" senza dare errore.

## Link simbolici tra le skill
<!-- pm:id=symlink hash=282aa716 -->
**Dove:** `skills/pullmino-tour/FORMAT.md` e gli equivalenti nelle altre skill; i link in `~/.claude/skills/`
**Problema:** le skill funzionano solo se i link in `~/.claude/skills/` puntano a questa cartella. Spostare il repo li rompe.
**Attenzione a:** dopo uno spostamento, rilanciare `npm link` e `pullmino install-skills`.

## Il comando installato usa la build, non il codice
<!-- pm:id=build-non-versionata hash=03e273f6 -->
**Dove:** la cartella dist, ignorata da git (`tsup.config.ts`)
**Problema:** il comando `pullmino` installato con `npm link` esegue il file compilato, non `src/`. Dopo una modifica al codice, finché non si ricompila, le skill continuano a usare la versione vecchia senza alcun avviso.
**Attenzione a:** lanciare `npm run build` dopo ogni modifica a `src/`, prima di provare una skill.

## Gli hook dipendono da dettagli di Claude Code
<!-- pm:id=hook-claude-code hash=4e9728c9 -->
**Dove:** `src/commands/hook.ts`, `src/commands/status.ts`
**Problema:** gli hook leggono `session_id` e `cwd` dal JSON che Claude Code passa loro, e il wrap riconosce la sessione in corso dalla variabile d'ambiente `CLAUDE_CODE_SESSION_ID`, che non risulta documentata. L'hook di fine sessione ha pochissimo tempo (1,5 secondi di default): oggi ne impiega circa 0,4. Per non disturbare la sessione, ogni errore degli hook è silenzioso.
**Attenzione a:** se dopo un aggiornamento di Claude Code le sessioni senza wrap non vengono più segnalate, o il contesto del wrap dice sempre che l'inizio della sessione non è noto, il primo sospetto è qui. Non c'è nessun errore a segnalarlo.

## Il wrap automatico dipende da claude e dal suo accesso
<!-- pm:id=wrap-automatico hash=d2aafa52 -->
**Dove:** `src/commands/wrap.ts`
**Problema:** `pullmino wrap --auto` lancia `claude -p` con un elenco preciso di opzioni e permessi, e consuma il piano in uso. Non funziona se l'accesso di `claude` è scaduto. I test usano un'esecuzione finta: che le opzioni siano ancora valide lo dice solo una prova reale.
**Attenzione a:** dopo un aggiornamento di Claude Code riprovarlo su un repo di prova. Per un uso non presidiato serve un token che non scada (`claude setup-token`).

## Testi della memoria in più lingue
<!-- pm:id=lingue hash=f3459137 -->
**Dove:** `src/memory/lang.ts`, `skills/_shared/templates/`, `src/commands/tour.ts`
**Problema:** una lingua della memoria vive in tre posti: i testi in `src/memory/lang.ts`, i modelli in una cartella per lingua, e le etichette di `HOTSPOTS.md` che il tour legge per riconoscere "dove" e "attenzione a". Gli id delle sezioni e le provenienze invece restano italiani in ogni lingua, perché il codice li cerca per nome.
**Attenzione a:** per aggiungere una lingua servono tutti e tre; cambiare un id o un'etichetta in un modello rompe il tour o le memorie già scritte.

## Il pacchetto npm sarebbe incompleto
<!-- pm:id=pacchetto-npm hash=4a8004b4 -->
**Dove:** `package.json`, `skills/pullmino-bootstrap/FORMAT.md` e gli altri link simbolici tra le skill
**Problema:** `npm pack` esclude i link simbolici. In un pacchetto npm alle skill mancherebbero `FORMAT.md` e i modelli, e non funzionerebbero. Oggi non succede perché si installa dal repo e `"private": true` impedisce la pubblicazione.
**Attenzione a:** prima di pubblicare su npm sostituire i link con copie fatte in fase di build, e provare l'installazione dal pacchetto.
