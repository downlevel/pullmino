# pullmino – Panoramica

## In breve
<!-- pm:id=in-breve hash=c9e45ec4 -->
PullMino tiene una memoria di ogni progetto software: cosa fa, com'è fatto, perché è fatto così e dove si era rimasti. Serve a rientrare in pochi minuti nei progetti scritti in gran parte dall'AI, dove il codice cresce più in fretta della comprensione di chi lo possiede.

Stato: milestone M2 (ciclo di sessione). Esistono una CLI, `pullmino`, tre skill di Claude Code che la usano e due hook che segnalano le sessioni chiuse senza wrap. La specifica completa è in `pullmino.md`.

## Stack
<!-- pm:id=stack hash=1f07fe6c -->
- Skill di Claude Code (file `SKILL.md` in markdown): fanno tutto il lavoro che richiede un LLM.
- CLI in TypeScript per Node.js ≥ 22: commander, zod, yaml, picomatch. Dipendenze in `package.json`.
- Build con tsup, test con Vitest.
- Git di sistema.

## Come si avvia
<!-- pm:id=avvio hash=3176a9b7 -->
Installazione, dalla radice del repo: `npm install`, `npm run build`, `npm link`, poi `pullmino install-skills` e `pullmino install-hooks`. I dettagli sono nel `README.md`.

- In un repo qualsiasi, dentro Claude Code: `/pullmino-bootstrap`, `/pullmino-tour`, `/pullmino-wrap`.
- Da terminale: `pullmino status`, `pullmino check`, `pullmino tour`; `pullmino wrap --auto` per recuperare i commit rimasti fuori dalla memoria.
- Test: `npm test`. Controllo dei tipi: `npm run typecheck`.

Nessuna variabile d'ambiente e nessuna chiave API.

## Dove gira
<!-- pm:id=deploy hash=a8301a45 -->
In locale, sulla macchina dove si sviluppa. I dati fuori dai repo stanno in `~/.pullmino/` (registro dei progetti, stato locale, vault delle memorie private).

Il sito del progetto è su GitHub Pages, https://downlevel.github.io/pullmino/, pubblicato dalla cartella `docs/` a ogni push su `main`.
