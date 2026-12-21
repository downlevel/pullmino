import fs from 'node:fs';
import pc from 'picocolors';
import { loadProject, MEMORY_FILES, readLocalState, type MemoryFile, type OpenSession, type Target, type UnwrappedSession } from '../core/project.js';
import { openUnwrapped } from '../core/sessionLog.js';
import { commitsIn, currentBranch, git, gitIdentity, headShort, isAncestor, type Commit } from '../git/git.js';
import { loadMemoryFiles } from '../memory/load.js';
import { checkRefs } from '../memory/refs.js';
import { entryDate, protection } from '../memory/sections.js';

export interface MemoryStatus {
  dir: string;
  mode: 'public' | 'private';
  id: string;
  name: string;
  language: string;
  deploy: string;
  files: MemoryFile[];
  missing_files: MemoryFile[];
  last_covered_commit: string | null;
  last_entry_date: string | null;
  coverage_basis: 'commit' | 'data' | 'nessuna';
  pending_commits: Commit[];
  uncommitted_files: number;
  last_tour: string | null;
  commits_since_last_tour: Commit[] | null;
  broken_refs: { file: MemoryFile; ref: string }[];
  untracked_refs: { file: MemoryFile; ref: string }[];
  /** Sezioni che non vanno sovrascritte senza chiedere. */
  protected_sections: { file: MemoryFile; id: string; reason: 'manual' | 'edited' }[];
  /** Sezioni senza hash: memoria creata prima della CLI. */
  unstamped_sections: number;
  /** Sessioni di Claude Code chiuse lasciando commit non registrati (le annota l'hook di fine sessione). */
  unwrapped_sessions: UnwrappedSession[];
  /** La sessione di Claude Code da cui è stato lanciato il comando, se l'hook ne ha annotato l'inizio. */
  current_session: (OpenSession & { id: string }) | null;
}

export interface Status {
  root: string;
  head: string | null;
  branch: string | null;
  git_identity: { name: string | null; email: string | null };
  memory: MemoryStatus | null;
}

function currentSession(sessions: Record<string, OpenSession>, wanted?: string): MemoryStatus['current_session'] {
  const id = wanted ?? process.env.CLAUDE_CODE_SESSION_ID;
  const found = id ? sessions[id] : undefined;
  return id && found ? { id, ...found } : null;
}

export function getStatus(target: Target & { session?: string } = {}): Status {
  const { root, memory } = loadProject(target);
  const head = headShort(root);
  const status: Status = { root, head, branch: currentBranch(root), git_identity: gitIdentity(root), memory: null };
  if (!memory) return status;

  const files = loadMemoryFiles(memory.dir);
  const journal = files.get('JOURNAL.md')?.doc;
  const top = journal?.sections.find((s) => s.kind === 'entry') ?? null;
  const covered = top?.attrs.head ?? null;
  const coveredDate = top ? entryDate(top) : null;

  let pending: Commit[] = [];
  let basis: MemoryStatus['coverage_basis'] = 'nessuna';
  if (head) {
    if (covered && covered !== 'none' && isAncestor(root, covered)) {
      pending = commitsIn(root, [`${covered}..HEAD`]);
      basis = 'commit';
    } else if (coveredDate) {
      // L'hash registrato non è più nella storia (rebase, amend, squash): si ripiega sulla data.
      pending = commitsIn(root, [`--since=${coveredDate}T00:00:00`]);
      basis = 'data';
    } else pending = commitsIn(root, []);
  }

  const local = readLocalState(memory.config.id);
  let sinceTour: Commit[] | null = null;
  if (local.last_tour_commit && isAncestor(root, local.last_tour_commit)) {
    sinceTour = commitsIn(root, [`${local.last_tour_commit}..HEAD`]);
  } else if (local.last_tour) sinceTour = commitsIn(root, [`--since=${local.last_tour}`]);

  const result: MemoryStatus = {
    dir: memory.dir,
    mode: memory.mode,
    id: memory.config.id,
    name: memory.config.name,
    language: memory.config.language,
    deploy: memory.config.deploy,
    files: [...files.keys()],
    missing_files: MEMORY_FILES.filter((f) => !files.has(f)),
    last_covered_commit: covered,
    last_entry_date: coveredDate,
    coverage_basis: basis,
    pending_commits: pending,
    uncommitted_files: (git(['status', '--porcelain'], root) ?? '')
      .split('\n')
      .filter((l) => l && !l.slice(3).startsWith('.pullmino/')).length,
    last_tour: local.last_tour ?? null,
    commits_since_last_tour: sinceTour,
    broken_refs: [],
    untracked_refs: [],
    protected_sections: [],
    unstamped_sections: 0,
    unwrapped_sessions: openUnwrapped(root, local.unwrapped ?? [], pending),
    current_session: currentSession(local.sessions ?? {}, target.session),
  };
  status.memory = result;

  for (const [file, { text, doc }] of files) {
    const refs = checkRefs(root, text);
    // Il diario è storia: una voce vecchia può citare un file che poi è stato cancellato.
    if (file !== 'JOURNAL.md') for (const ref of refs.broken) result.broken_refs.push({ file, ref });
    for (const ref of refs.untracked) result.untracked_refs.push({ file, ref });
    for (const section of doc.sections) {
      if (section.kind === 'plain') continue;
      if (!section.attrs.hash) result.unstamped_sections++;
      const why = protection(section);
      if (why) result.protected_sections.push({ file, id: section.attrs.id ?? `voce ${entryDate(section) ?? '?'}`, reason: why });
    }
  }
  return status;
}

function groupByRef(items: { file: MemoryFile; ref: string }[]): string[] {
  const map = new Map<string, string[]>();
  for (const { file, ref } of items) map.set(ref, [...(map.get(ref) ?? []), file.replace('.md', '')]);
  return [...map].map(([ref, files]) => `  ${ref}  ${pc.dim(`(in ${files.join(', ')})`)}`);
}

export function printStatus(s: Status): void {
  console.log(`${pc.bold('Repo:')}       ${s.root}  (${s.branch ?? '?'} @ ${s.head ?? 'nessun commit'})`);
  if (!s.memory) {
    console.log(`${pc.bold('Memoria:')}    assente. Creala con /pullmino-bootstrap oppure \`pullmino init\`.`);
    return;
  }
  const m = s.memory;
  console.log(`${pc.bold('Memoria:')}    ${m.dir}  (modalità ${m.mode}, id ${m.id})`);
  if (m.missing_files.length) console.log(pc.yellow(`Mancanti:   ${m.missing_files.join(', ')}`));
  const basis = m.coverage_basis === 'data' ? pc.yellow(' [per data: il commit registrato non è più nella storia]') : '';
  console.log(`${pc.bold('Coperto:')}    fino a ${m.last_covered_commit ?? '—'} del ${m.last_entry_date ?? '—'}${basis}`);
  const fresh = m.pending_commits.length === 0;
  console.log(`${pc.bold('Da coprire:')} ${(fresh ? pc.green : pc.yellow)(`${m.pending_commits.length} commit`)}, ${m.uncommitted_files} file non committati`);
  for (const c of m.pending_commits.slice(0, 30)) console.log(`  ${pc.dim(c.hash)} ${c.date} ${c.subject}`);
  if (m.pending_commits.length > 30) console.log(`  … altri ${m.pending_commits.length - 30}`);
  const since = m.commits_since_last_tour ? `  (${m.commits_since_last_tour.length} commit da allora)` : '';
  console.log(`${pc.bold('Ultimo tour:')} ${m.last_tour ?? 'mai'}${since}`);
  if (m.unwrapped_sessions.length) {
    console.log(pc.yellow('Sessioni chiuse senza wrap:'));
    for (const u of m.unwrapped_sessions) console.log(`  ${u.ended_at.slice(0, 10)}  ${u.commits} commit non registrati  ${pc.dim(`(${u.from ?? 'inizio'}..${u.to})`)}`);
  }
  if (m.broken_refs.length) {
    console.log(pc.red('File citati che non esistono più:'));
    groupByRef(m.broken_refs).forEach((l) => console.log(l));
  }
  if (m.untracked_refs.length) {
    console.log(pc.yellow('File citati ma non versionati da git (esistono solo in questa copia di lavoro):'));
    groupByRef(m.untracked_refs).forEach((l) => console.log(l));
  }
  if (m.protected_sections.length) {
    console.log(pc.yellow('Sezioni protette (da non sovrascrivere senza chiedere):'));
    for (const p of m.protected_sections) {
      console.log(`  ${p.file}#${p.id}  ${pc.dim(p.reason === 'manual' ? 'marcata manuale' : 'modificata a mano')}`);
    }
  }
  if (m.unstamped_sections) {
    console.log(pc.dim(`${m.unstamped_sections} sezioni senza hash (memoria creata prima della CLI): \`pullmino stamp\` le protegge.`));
  }
  if (!s.git_identity.name || !s.git_identity.email) {
    console.log(pc.yellow('Autore git non configurato: imposta `git config user.name` e `user.email` prima di committare la memoria.'));
  }
}

export const memoryExists = (dir: string) => fs.existsSync(dir);
