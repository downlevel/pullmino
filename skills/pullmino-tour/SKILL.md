---
name: pullmino-tour
description: Il giro di rientro su un progetto - legge la memoria PullMino e presenta un briefing breve su cos'è il progetto, com'è fatto, dove si era rimasti, cosa è cambiato dall'ultima visita e a cosa fare attenzione. Usala quando l'utente torna su un progetto dopo una pausa e dice "dove ero rimasto?", "rinfrescami la memoria su questo progetto", "fammi il punto", "cos'è questo progetto?", o dice /pullmino-tour (con `--short` per la versione breve).
---

# pullmino-tour — il giro di rientro

L'utente torna su un progetto dopo giorni o mesi. In meno di cinque minuti di lettura deve sapere cos'è, com'è fatto, dove era rimasto e cosa fare adesso.

Questa skill **legge soltanto**: non modifica la memoria né il codice.

Esiste anche il comando da terminale `pullmino tour`, che compone lo stesso briefing senza LLM. La skill aggiunge ciò che il comando non può fare: scegliere cosa conta e riassumere.

## Prima di tutto

1. Esegui `pullmino tour --json --no-record` dalla cartella del repo. Ti dà le parti del briefing già estratte dalla memoria (`parts`), lo stato (`state`) e i dettagli (`status`).
   - Se la memoria non esiste, dillo e proponi `/pullmino-bootstrap`. Fermati.
2. Se una parte è troncata o ti serve altro (per esempio una decisione che spiega l'architettura), leggi il file nella cartella della memoria indicata in `status.dir`.

Il briefing si compone **dalla memoria**. Non rileggere il codice per riscriverla: se la memoria è sbagliata o vecchia, il tour deve farlo notare, non nasconderlo.

## Il briefing

Scrivilo nella lingua della memoria, in questo ordine. Deve stare in una o due schermate: scegli cosa conta, non ricopiare i file.

1. **In breve** — cos'è il progetto, a cosa serve, in che stato è, come si avvia (i comandi esatti). Massimo 5 righe.
2. **Come è fatto** — la mappa essenziale: le parti principali e come si parlano. 5–8 righe o un piccolo schema.
3. **Dove eri rimasto** — il punto in cui eri, la prossima cosa da fare, cosa non funziona, e le ultime una o due sessioni dal diario, con la data.
4. **Cosa è cambiato dall'ultima visita** — i commit arrivati dall'ultimo tour, riassunti per tema (non elencati uno a uno). Se è il primo tour, dillo e salta il confronto.
5. **Attenzione a** — le 2–4 zone fragili più rilevanti per ciò che c'è da fare adesso, con il file.
6. **Da leggere per primi** — 3–5 file, ognuno con il motivo.

Con l'argomento `--short` scrivi solo i punti 1 e 3.

## Onestà sullo stato della memoria

Subito dopo il briefing, in una sezione **Stato della memoria**, segnala solo ciò che c'è da segnalare:

- **Commit non coperti**: quanti sono e di quando, di cosa trattano secondo i messaggi di commit, e che il briefing non li include. Suggerisci `/pullmino-wrap` per recuperarli.
- **Sessioni chiuse senza wrap** (`status.unwrapped_sessions`): quante e di quando. Di quel lavoro la memoria non conosce il perché.
- **Lavoro non committato** nel repo.
- **File citati che non esistono più**: sono il segnale che quella parte della memoria è invecchiata.
- **File citati ma non versionati**: esistono solo in questa copia di lavoro. Se sono tanti, è lavoro importante non ancora committato: dillo.
- **Ipotesi**: quando riporti qualcosa che viene da una voce `ricostruito`, marcalo con "(ipotesi)". Le voci `documento` non vanno marcate.
- **Età**: se l'ultima voce del diario è più vecchia di tre mesi, dillo.

Se è tutto a posto, basta una riga: "Memoria aggiornata all'ultimo commit."

## Chiusura

1. Registra la visita: `pullmino tour --record-only`.
2. Termina con una sola riga che propone il passo successivo più sensato: la prima voce di "Da fare", oppure il `wrap` di recupero se la memoria è indietro.
