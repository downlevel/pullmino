# pullmino – Prossimi passi

## Dove sono rimasto
<!-- pm:id=punto hash=e8f6cf4a -->
PullMino è pubblico su GitHub (D-010) e pronto per un primo lancio piccolo. Il sito è online, l'installazione da zero è stata provata il 2026-12-25, i test girano da soli su GitHub e `pullmino init` avvisa se la memoria sta per finire in un repo pubblico.

M2 è in uso. Bootstrap attraverso la CLI, wrap veri e hook di sessione hanno funzionato su altri progetti. Manca una prova reale di `pullmino wrap --auto`.

I tour fatti finora sono serviti, ma il criterio di M0 resta aperto: chiede un tour dopo almeno una settimana di pausa, e il più vicino è avvenuto dopo circa sei giorni.

## Da fare
<!-- pm:id=da-fare hash=b6c4bca8 -->
- [ ] Lanciare `/pullmino-tour` su un progetto fermo da almeno una settimana e ricavarne una demo (GIF o esempio) per README e sito, senza dati privati. Annotare cosa manca o è di troppo nel briefing: chiude anche il criterio di M0.
- [ ] Creare la release `v0.1.0` su GitHub, dopo la demo.
- [ ] Scrivere il primo post di presentazione e raccogliere i riscontri prima di allargare la promozione.
- [ ] Provare `pullmino wrap --auto` su un repo reale con commit rimasti fuori dalla memoria, e leggere con `git diff` cosa ha scritto.
- [ ] Correggere formato, skill e CLI in base a prove e riscontri. Poi M3 (la flotta): vedi la roadmap in `pullmino.md`.

## Non funziona
<!-- pm:id=rotto hash=5e4c8500 -->
- Niente di rotto nell'uso.
- Senza `gh` il bootstrap non può rilevare da solo se un repo è pubblico e lo chiede all'utente.

## Idee
<!-- pm:id=idee hash=199e5758 -->
- Una domanda di quiz alla fine del tour (prevista in M3).
- Dopo una riscrittura della storia, `pullmino context wrap` considera da coprire tutto il repo: con un commit unico il diff è di migliaia di righe. Riconoscere un commit radice enorme e riassumerlo invece di stamparlo.
- Unire o riscrivere i commit della memoria fa sparire l'HEAD registrato nel diario: si potrebbe riconoscere il caso e proporre di riallineare la voce.
