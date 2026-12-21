import fs from 'node:fs';
import path from 'node:path';
import { loadProject, type Target } from '../core/project.js';
import { PullminoError } from '../core/errors.js';
import { sessionCommits } from '../core/sessionLog.js';
import { git, gitIdentity, headShort, type Commit } from '../git/git.js';
import { loadMemoryFiles } from '../memory/load.js';
import { makeSkipper } from '../safety/ignore.js';
import { redactSecrets } from '../safety/secrets.js';
import { compactableMonths, decisionHints, journalTooLong, nextDecisionId } from './hints.js';
import { listSessions } from './sessions.js';
import { getStatus } from './status.js';

/**
 * Prepara per l'agente i dati già filtrati: niente lockfile, binari o diff enormi
 * (riassunti in una riga), niente file di segreti, segreti oscurati nel testo.
 */
export interface ContextOptions extends Target {
  /** Id della sessione di Claude Code in corso (default: la variabile CLAUDE_CODE_SESSION_ID). */
  session?: string;
  today?: string;
  maxLinesPerFile?: number;
  maxLinesTotal?: number;
}

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

interface FileChange {
  file: string;
  added: number | null;
  deleted: number | null;
}

function numstat(root: string, args: string[]): FileChange[] {
  const out = git(['diff', '--numstat', ...args, '--', '.', ':(exclude).pullmino'], root);
  if (!out) return [];
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [a = '', d = '', ...rest] = line.split('\t');
      return { file: rest.join('\t'), added: a === '-' ? null : Number(a), deleted: d === '-' ? null : Number(d) };
    });
}

/** Elenco dei file cambiati e diff dei soli file utili, entro i limiti di lunghezza. */
function diffSection(root: string, diffArgs: string[], options: ContextOptions, userIgnore: string[]): string {
  const skip = makeSkipper(userIgnore);
  const perFile = options.maxLinesPerFile ?? 200;
  let budget = options.maxLinesTotal ?? 2500;
  const changes = numstat(root, diffArgs);
  if (!changes.length) return '_Nessuna modifica._\n';
  const list: string[] = [];
  const diffs: string[] = [];
  for (const c of changes) {
    const size = c.added === null ? 'binario' : `+${c.added} −${c.deleted}`;
    const why = skip(c.file);
    if (why || c.added === null) {
      list.push(`- \`${c.file}\` (${size}) — contenuto omesso: ${why === 'segreto' ? 'può contenere segreti' : why ? 'file generato o ignorato' : 'binario'}`);
      continue;
    }
    list.push(`- \`${c.file}\` (${size})`);
    if (budget <= 0) continue;
    const full = (git(['diff', ...diffArgs, '--', c.file], root) ?? '').split('\n');
    const take = Math.min(perFile, budget, full.length);
    budget -= take;
    const cut = full.length > take ? `\n… (${full.length - take} righe di diff omesse)` : '';
    diffs.push(`### ${c.file}\n\`\`\`diff\n${full.slice(0, take).join('\n')}${cut}\n\`\`\``);
  }
  if (budget <= 0) diffs.push('_Limite complessivo raggiunto: gli altri diff sono omessi. Guarda i singoli file se servono._');
  return `${list.join('\n')}\n\n${diffs.join('\n\n')}\n`;
}

export function contextWrap(options: ContextOptions = {}): string {
  const status = getStatus(options);
  const m = status.memory;
  if (!m) throw new PullminoError('nessuna memoria per questo repo: usa /pullmino-bootstrap.');
  const { root } = status;
  const { memory } = loadProject(options);
  const out: string[] = [`# Contesto per il wrap — ${m.name}`, ''];
  out.push(`- Memoria: \`${m.dir}\` (modalità ${m.mode})`);
  out.push(`- HEAD: ${status.head ?? 'nessun commit'} sul branch ${status.branch ?? '?'}`);
  out.push(`- Ultima voce del diario: ${m.last_entry_date ?? '—'}, copre fino a ${m.last_covered_commit ?? '—'}${m.coverage_basis === 'data' ? ' (commit non più nella storia: intervallo stimato per data)' : ''}`);
  if (!status.git_identity.name || !status.git_identity.email) {
    out.push('- **Autore git non configurato**: il commit della memoria verrà rifiutato finché non si impostano `user.name` e `user.email`.');
  }

  out.push('', `## Commit da coprire (${m.pending_commits.length})`, '');
  if (!m.pending_commits.length) out.push('_Nessuno._');
  // Il corpo del messaggio è spesso l'unico posto in cui è scritto il perché di un commit.
  const line = (c: Commit) => {
    const bodyText = (git(['log', '-1', '--format=%b', c.hash], root) ?? '').trim();
    const quoted = bodyText ? bodyText.split('\n').slice(0, 12).map((l) => `  > ${l}`) : [];
    return [`- \`${c.hash}\` ${c.date} ${c.author}: ${c.subject}`, ...quoted].join('\n');
  };
  const ignore = memory?.config.ignore ?? [];
  const oldest = m.pending_commits.at(-1)?.hash ?? '';
  const base = !m.pending_commits.length
    ? null
    : m.coverage_basis === 'commit' && m.last_covered_commit
      ? m.last_covered_commit
      : (git(['rev-parse', '--verify', '-q', `${oldest}^`], root) ?? EMPTY_TREE);

  // Se l'hook ha annotato l'inizio della sessione, si sa quali commit sono nati qui e quali altrove.
  const session = m.current_session;
  const inSession = session ? sessionCommits(root, session) : null;
  const mine = new Set((inSession ?? []).map((c) => c.hash));
  const outside = inSession ? m.pending_commits.filter((c) => !mine.has(c.hash)) : [];
  const own = inSession ? m.pending_commits.filter((c) => mine.has(c.hash)) : m.pending_commits;

  if (m.pending_commits.length && base) {
    if (!inSession) {
      out.push(...m.pending_commits.map(line), '');
      out.push("_L'inizio di questa sessione non è noto (hook non installato, o storia riscritta): distingui tu i commit che non vengono da questa sessione._");
      out.push('', '## Modifiche dei commit da coprire', '', diffSection(root, [base, 'HEAD'], options, ignore));
    } else {
      out.push(`### Di questa sessione (${own.length})`, '', ...(own.length ? own.map(line) : ['_Nessuno._']), '');
      out.push(`### Fatti fuori da questa sessione (${outside.length})`, '');
      if (!outside.length) out.push('_Nessuno._');
      else {
        out.push('_Vanno in una voce di diario separata, con provenienza `ricostruito`: non conosci il perché, hai solo i messaggi._', '');
        out.push(...outside.map(line));
      }
      const cut = session?.head ?? null;
      if (outside.length && cut) out.push('', '## Modifiche dei commit fatti fuori da questa sessione', '', diffSection(root, [base, cut], options, ignore));
      if (own.length) out.push('', '## Modifiche dei commit di questa sessione', '', diffSection(root, [outside.length && cut ? cut : base, 'HEAD'], options, ignore));
    }
  }
  if (m.unwrapped_sessions.length) {
    out.push('', '## Sessioni chiuse senza wrap', '');
    for (const u of m.unwrapped_sessions) out.push(`- ${u.ended_at.slice(0, 10)}: ${u.commits} commit non registrati (\`${u.from ?? 'inizio'}..${u.to}\`)`);
    out.push('', "_Sono tra i commit fatti fuori da questa sessione. Le trascrizioni (`pullmino sessions`) possono dire il perché._");
  }
  out.push('');

  out.push('## Lavoro non committato', '');
  const porcelain = (git(['status', '--porcelain'], root) ?? '').split('\n').filter((l) => l && !l.slice(3).startsWith('.pullmino/'));
  if (!porcelain.length) out.push('_Niente._', '');
  else {
    const untracked = porcelain.filter((l) => l.startsWith('??')).map((l) => `- \`${l.slice(3)}\` (nuovo, non tracciato)`);
    if (untracked.length) out.push(...untracked, '');
    if (status.head) out.push(diffSection(root, ['HEAD'], options, memory?.config.ignore ?? []));
  }

  const files = loadMemoryFiles(m.dir);
  const hints = decisionHints(root, base ?? status.head, m.pending_commits);
  out.push('## Possibili decisioni da registrare', '');
  if (!hints.length) out.push('_Nessun indizio dai file cambiati. Valgono comunque le scelte fatte a voce in sessione._', '');
  else {
    out.push(...hints.map((h) => `- ${h}`), '');
    out.push(`_Sono indizi, non decisioni: registra solo le scelte di cui fra sei mesi ci si chiederà il perché, e solo dopo conferma. Prossimo id libero: \`${nextDecisionId(files.get('DECISIONS.md'))}\`._`, '');
  }

  const journal = files.get('JOURNAL.md');
  if (journalTooLong(journal)) {
    const months = compactableMonths(journal, options.today ?? new Date().toISOString().slice(0, 10));
    out.push('## Diario da compattare', '');
    if (!months.length) out.push('_Il diario supera la lunghezza indicativa, ma non ci sono mesi abbastanza vecchi con più voci._', '');
    else {
      out.push("_Il diario supera la lunghezza indicativa. Proponi all'utente di riassumere questi mesi in una voce ciascuno (operazione `journal-compact`)._", '');
      for (const month of months) out.push(`- **${month.month}** (${month.entries.length} voci): ${month.entries.map((t) => t.slice(13)).join('; ')}`);
      out.push('');
    }
  }

  out.push('## Stato della memoria', '');
  const notes: string[] = [];
  for (const b of m.broken_refs) notes.push(`- ${b.file} cita un file che non esiste più: \`${b.ref}\``);
  for (const u of m.untracked_refs) notes.push(`- ${u.file} cita un file non versionato: \`${u.ref}\``);
  for (const p of m.protected_sections) {
    notes.push(`- ${p.file}#${p.id} è protetta (${p.reason === 'manual' ? 'marcata manuale' : 'modificata a mano'}): per cambiarla serve il sì dell'utente e \`--force ${p.id}\``);
  }
  out.push(...(notes.length ? notes : ['_Niente da segnalare._']));

  return redactSecrets(out.join('\n') + '\n').text;
}

const MANIFESTS = [
  'package.json', 'pyproject.toml', 'requirements.txt', 'Pipfile', 'pom.xml', 'build.gradle', 'go.mod', 'Cargo.toml',
  'composer.json', 'Gemfile', 'docker-compose.yml', 'docker-compose.yaml', 'Dockerfile', 'vercel.json', 'netlify.toml',
  'Makefile', 'Procfile', 'fly.toml',
];

export function contextBootstrap(options: ContextOptions = {}): string {
  const status = getStatus(options);
  const { root } = status;
  const skip = makeSkipper();
  const tracked = (git(['ls-files'], root) ?? '').split('\n').filter(Boolean);
  const out: string[] = [`# Contesto per il bootstrap — ${path.basename(root)}`, ''];

  if (status.memory) out.push(`> **La memoria esiste già** in \`${status.memory.dir}\`. Non rigenerarla senza una richiesta esplicita.`, '');
  out.push(`- Repo: \`${root}\``);
  out.push(`- Remote: ${git(['remote', 'get-url', 'origin'], root)?.replace(/\/\/[^@/]+@/, '//') ?? 'nessuno'}`);
  out.push(`- HEAD: ${status.head ?? 'nessun commit'} sul branch ${status.branch ?? '?'}`);
  const id = gitIdentity(root);
  out.push(`- Autore git: ${id.name && id.email ? 'configurato' : '**non configurato** (serve prima di committare la memoria)'}`);
  out.push(`- File tracciati: ${tracked.length}`);

  out.push('', '## Manifest e configurazioni trovati', '');
  const manifests = tracked.filter((f) => MANIFESTS.includes(path.basename(f)) && f.split('/').length <= 3);
  out.push(manifests.length ? manifests.map((f) => `- \`${f}\``).join('\n') : '_Nessuno._');
  const hints: string[] = [];
  if (tracked.some((f) => f === 'vercel.json') || fs.existsSync(path.join(root, '.vercel'))) hints.push('vercel');
  if (tracked.some((f) => /\.service$|nginx|Caddyfile/i.test(f))) hints.push('servizio su server (systemd/nginx/caddy)');
  if (tracked.some((f) => /^docker-compose\.ya?ml$/.test(f))) hints.push('docker compose');
  if (hints.length) out.push('', `Indizi sul deploy: ${hints.join(', ')}.`);

  out.push('', '## Documenti esistenti', '');
  const docs = tracked.filter((f) => /\.(md|mdx|rst|txt)$/i.test(f) && f.split('/').length <= 2 && !f.startsWith('.pullmino/'));
  out.push(docs.length ? docs.map((f) => `- \`${f}\``).join('\n') : '_Nessuno._');

  out.push('', '## Struttura (file per cartella)', '');
  const dirs = new Map<string, number>();
  for (const f of tracked) {
    if (skip(f)) continue;
    const dir = f.includes('/') ? f.split('/').slice(0, 2).join('/').replace(/\/[^/]*\.[^/]*$/, '') : '.';
    dirs.set(dir, (dirs.get(dir) ?? 0) + 1);
  }
  out.push([...dirs].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([d, n]) => `- \`${d}/\` ${n}`).join('\n'));

  out.push('', '## File più grandi (righe)', '');
  const sizes = tracked
    .filter((f) => !skip(f) && /\.(ts|tsx|js|jsx|mjs|py|go|rs|java|kt|rb|php|cs|c|cpp|h|swift|vue|svelte|sql|sh)$/.test(f))
    .map((f) => {
      try {
        return { f, n: fs.readFileSync(path.join(root, f), 'utf8').split('\n').length };
      } catch {
        return { f, n: 0 };
      }
    })
    .sort((a, b) => b.n - a.n)
    .slice(0, 15);
  out.push(sizes.map((s) => `- \`${s.f}\` ${s.n}`).join('\n') || '_Nessuno._');

  out.push('', '## File più modificati (numero di commit)', '');
  const churn = new Map<string, number>();
  for (const f of (git(['log', '--format=', '--name-only'], root) ?? '').split('\n')) {
    if (f && !skip(f) && !f.startsWith('.pullmino/')) churn.set(f, (churn.get(f) ?? 0) + 1);
  }
  out.push([...churn].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([f, n]) => `- \`${f}\` ${n}`).join('\n') || '_Nessuno._');

  out.push('', '## Storia (dal più vecchio)', '');
  const log = (git(['log', '--reverse', '--format=%h %cs %s'], root) ?? '').split('\n').filter(Boolean);
  const maxLog = 400;
  out.push(log.length ? log.slice(-maxLog).map((l) => `- ${l}`).join('\n') : '_Nessun commit._');
  if (log.length > maxLog) out.push(`\n_(mostrati gli ultimi ${maxLog} di ${log.length} commit)_`);

  out.push('', '## TODO, FIXME, HACK nel codice', '');
  const todos = (git(['grep', '-n', '-I', '-E', '\\b(TODO|FIXME|HACK|XXX)\\b', '--', '.', ':(exclude).pullmino', ':(exclude)*.md'], root) ?? '')
    .split('\n')
    .filter((l) => l && !skip(l.split(':')[0] ?? ''));
  out.push(todos.length ? todos.slice(0, 60).map((l) => `- ${l.slice(0, 200)}`).join('\n') : '_Nessuno._');
  if (todos.length > 60) out.push(`\n_(altri ${todos.length - 60} omessi)_`);

  out.push('', '## Branch non uniti e lavoro non committato', '');
  const branches = (git(['branch', '-a', '--no-merged'], root) ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  out.push(branches.length ? branches.map((b) => `- branch non unito: ${b}`).join('\n') : '- Nessun branch non unito.');
  const dirty = (git(['status', '--porcelain'], root) ?? '').split('\n').filter(Boolean);
  out.push(dirty.length ? `- ${dirty.length} file con modifiche non committate:\n${dirty.slice(0, 30).map((l) => `  - ${l}`).join('\n')}` : '- Nessuna modifica non committata.');

  out.push('', '## Trascrizioni delle sessioni Claude Code', '');
  const sessions = listSessions(root);
  out.push(
    sessions.length
      ? sessions.map((s) => `- ${s.date} ${s.kb} KB \`${s.file}\``).join('\n') + '\n\nLeggi ciò che ha scritto l\'utente con `pullmino sessions show <file>`.'
      : '_Nessuna: per il perché delle scelte restano i documenti, le PR e l\'intervista._',
  );

  return redactSecrets(out.join('\n') + '\n').text;
}
