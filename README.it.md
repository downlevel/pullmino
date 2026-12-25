<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.png">
    <img alt="PullMino" src="assets/logo.png" width="360">
  </picture>
</p>
<p align="center"><a href="README.md">English</a> · <b>Italiano</b> · <a href="https://downlevel.github.io/pullmino/it/">Sito</a></p>

> Il pulmino che ti riporta dentro i tuoi progetti.

PullMino tiene una memoria di ogni progetto software: cosa fa, com'è fatto, perché è fatto così e dove eri rimasto. È pensato per i progetti sviluppati con l'AI, dove il codice cresce più in fretta della comprensione di chi lo possiede.

## Cosa contiene

Una CLI (`pullmino`) e tre skill di Claude Code. Nessuna chiave API: i testi li scrive l'agente nelle skill, la CLI raccoglie i dati e applica le modifiche con le garanzie.

| Skill | Quando | Cosa fa |
|---|---|---|
| `/pullmino-bootstrap` | una volta per progetto | crea la memoria, anche di un repo già esistente, e ti intervista su ciò che non si può dedurre |
| `/pullmino-wrap` | a fine sessione | aggiorna diario, prossimi passi, decisioni, zone fragili |
| `/pullmino-tour` | quando torni su un progetto | briefing di rientro (`--short` per la versione breve) |

| Comando | Cosa fa |
|---|---|
| `pullmino init` | crea config e registro; i contenuti li scrive `/pullmino-bootstrap`. Senza `--mode` la memoria va nel repo: ti avvisa se il repo è, o potrebbe essere, pubblico |
| `pullmino status` | memoria aggiornata o no, commit da coprire, sezioni protette |
| `pullmino check` | verifica formato, file citati, sezioni invecchiate, segreti |
| `pullmino tour` | briefing di rientro composto dalla memoria, senza LLM |
| `pullmino context <wrap\|bootstrap>` | prepara per l'agente i dati già filtrati |
| `pullmino apply` | applica alla memoria le operazioni proposte dall'agente |
| `pullmino stamp` | aggiunge l'hash alle sezioni di una memoria creata prima della CLI (`--commit [titolo]` committa la sola memoria) |
| `pullmino sessions` | trascrizioni delle sessioni Claude Code del progetto |
| `pullmino install-skills` | collega le skill in `~/.claude/skills` |
| `pullmino install-hooks` | aggiunge a Claude Code gli hook che segnalano le sessioni chiuse senza wrap (`--remove` li toglie) |
| `pullmino wrap --auto` | wrap di recupero senza sessione interattiva, tramite `claude -p` |

## Installazione

Serve Node.js ≥ 22 e [Claude Code](https://claude.com/claude-code), con un account Claude: il lavoro di scrittura lo fanno le skill dentro le sessioni di Claude Code. PullMino non è pubblicato su npm, si installa dal repo.

```bash
git clone https://github.com/downlevel/pullmino.git
cd pullmino
npm install
npm run build
npm link
pullmino install-skills
pullmino install-hooks
```

`install-hooks` è facoltativo ma consigliato: aggiunge due hook alle impostazioni globali di Claude Code, così le sessioni chiuse senza wrap vengono segnalate. `pullmino install-hooks --remove` li toglie.

Le skill compaiono nelle nuove sessioni di Claude Code. `install-skills` crea link simbolici verso la cartella del repo: se la sposti, rilancia il comando.

## Dove sta la memoria

| Modalità | Cartella | Per |
|---|---|---|
| `public` | `.pullmino/` nel repo, versionata | repo privati |
| `private` | `~/.pullmino/vault/<id>/`, fuori dal repo | repo pubblici |

Sei file markdown: `OVERVIEW.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `JOURNAL.md`, `NEXT.md`, `HOTSPOTS.md`. Il formato è descritto in [`skills/_shared/FORMAT.md`](skills/_shared/FORMAT.md).

Questo repo usa la modalità `public` anche se è pubblico, ed è una scelta: la sua memoria, in [`.pullmino/`](.pullmino/), è scritta pensando che chiunque possa leggerla e serve anche da esempio di come appare una memoria PullMino (vedi D-007 in [`DECISIONS.md`](.pullmino/DECISIONS.md)). Per i tuoi repo pubblici, se nella memoria vuoi scrivere appunti personali, usa `private`.

## Lingua

La CLI parla inglese. La memoria è scritta nella lingua indicata nel suo `config.yml`: modelli, briefing del tour e sezione del `CLAUDE.md` esistono in inglese (`en`) e in italiano (`it`); per le altre lingue l'agente parte dai modelli inglesi e li traduce.

Le memorie nuove usano `language` della config globale, `~/.pullmino/config.yml`, oppure l'inglese se non è impostata. Per avere le memorie in italiano:

```yaml
language: it
```

`pullmino init --language <codice>` la sceglie per un singolo progetto. Gli id delle sezioni e i valori di provenienza (`sessione`, `ricostruito`…) sono identificatori e restano uguali in tutte le lingue.

## Ciclo di sessione

- **Hook** (`pullmino install-hooks`): all'inizio di una sessione di Claude Code PullMino annota il commit di partenza; alla fine, se la sessione ha lasciato commit che il diario non registra, la segna come chiusa senza wrap. `status`, `tour` e la sessione successiva lo segnalano.
- **Wrap** (`/pullmino-wrap`): il contesto distingue i commit della sessione da quelli fatti fuori, che finiscono in una voce a parte marcata `ricostruito`. Propone gli indizi di possibili decisioni (dipendenze, schema dei dati, deploy, cartelle nate o sparite) e i mesi del diario da compattare.
- **Recupero** (`pullmino wrap --auto`): scrive una voce `ricostruito` per i commit rimasti fuori, senza fare domande e senza toccare decisioni o sezioni protette.

## Garanzie

- La memoria si modifica solo con `pullmino apply`: ogni sezione ha un'ancora con l'hash del contenuto scritto da PullMino. Se l'hash non corrisponde, la sezione è stata modificata a mano e non viene sovrascritta senza conferma (`--force`).
- Le eliminazioni richiedono `--allow-delete`.
- I segreti riconosciuti vengono oscurati prima della scrittura.
- La memoria ha un commit suo, marcato `[pullmino]`, rifiutato se l'autore git non è configurato.

## Sviluppo

```bash
npm test
npm run typecheck
```

La specifica iniziale è in [`pullmino.md`](pullmino.md).

## Limiti noti

- PullMino è giovane (0.1.0). È sviluppato su Linux; su Windows non è stato provato, e le skill si basano su link simbolici.
- Una vista d'insieme di tutti i progetti (`fleet`) e una dashboard sono previste, ma non ci sono ancora.
- Senza gli hook installati il wrap non sa quali commit sono nati nella sessione: lo deve distinguere l'agente.
- Una memoria creata prima della CLI non ha gli hash: finché non si lancia `pullmino stamp --commit`, le modifiche manuali non sono protette.

## Licenza

[MIT](LICENSE)
