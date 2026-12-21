# pullmino – Prossimi passi

## Dove sono rimasto
<!-- pm:id=punto hash=a04e1930 -->
Dal 2026-12-21 PullMino è pubblico su GitHub (D-010): licenza MIT, README principale in inglese, logo nel README, storia ripartita da un commit unico. Nello stesso giorno CLI, skill e modelli sono passati all'inglese; la memoria segue la sua lingua (D-011).

M2 è scritta, committata e provata in un repo temporaneo: hook di sessione, wrap che separa i commit fatti fuori sessione, indizi di decisioni, compattazione del diario, `pullmino wrap --auto`. Su PullMino stesso l'hook di inizio sessione e l'attribuzione dei commit alla sessione sono stati visti funzionare in una sessione vera; restano da vedere la divisione quando c'è anche un commit fatto fuori sessione, e l'hook di fine sessione.

Le prove sul campo di M1 restano da fare: manca un wrap vero, con contenuto, su un altro repo, e il bootstrap attraverso la CLI non ha ancora girato su un repo reale.

Il tour ha girato una volta su un progetto vero, il 2026-11-14, subito dopo il bootstrap. Il criterio di M0 resta aperto, perché chiede un tour dopo almeno una settimana di pausa.

## Da fare
<!-- pm:id=da-fare hash=4567288a -->
- [ ] Fare un commit fuori da Claude Code, poi in una sessione con un altro commit controllare che `pullmino context wrap` metta il primo sotto "Fatti fuori da questa sessione".
- [ ] Chiudere una sessione con un commit e senza wrap, e controllare che compaia in `pullmino status`: è la prova dell'hook di fine sessione.
- [ ] Usare `/pullmino-wrap` alla fine della prossima sessione di lavoro vera su uno degli altri progetti con una memoria e controllare il risultato con `pullmino check`.
- [ ] Provare `pullmino wrap --auto` su un repo reale con commit rimasti fuori dalla memoria, e leggere con `git diff` cosa ha scritto.
- [ ] Provare `/pullmino-bootstrap` attraverso la CLI su un repo nuovo e controllare il risultato con `pullmino check`.
- [ ] Dal 2026-11-21, provare `/pullmino-tour` sul progetto del primo tour e annotare cosa manca o cosa è di troppo nel briefing. È il criterio che chiude M0.
- [ ] Correggere formato, skill e CLI in base a queste prove. Poi M3 (la flotta): vedi la roadmap in `pullmino.md`.

## Non funziona
<!-- pm:id=rotto hash=a8c67aff -->
- Niente di rotto nell'uso.
- Senza `gh` il bootstrap non può rilevare da solo se un repo è pubblico e lo chiede all'utente.
- Se una conversazione di Claude Code viene chiusa e poi ripresa, i commit fatti prima finiscono tra quelli "fatti fuori da questa sessione".

## Idee
<!-- pm:id=idee hash=199e5758 -->
- Una domanda di quiz alla fine del tour (prevista in M3).
- Dopo una riscrittura della storia, `pullmino context wrap` considera da coprire tutto il repo: con un commit unico il diff è di migliaia di righe. Riconoscere un commit radice enorme e riassumerlo invece di stamparlo.
- Unire o riscrivere i commit della memoria fa sparire l'HEAD registrato nel diario: si potrebbe riconoscere il caso e proporre di riallineare la voce.
