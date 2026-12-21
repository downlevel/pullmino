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
  coverage_basis: 'commit' | 'date' | 'none';
  pending_commits: Commit[];
  uncommitted_files: number;
  last_tour: string | null;
  commits_since_last_tour: Commit[] | null;
  broken_refs: { file: MemoryFile; ref: string }[];
  untracked_refs: { file: MemoryFile; ref: string }[];
  /** Sections not to be overwritten without asking. */
  protected_sections: { file: MemoryFile; id: string; reason: 'manual' | 'edited' }[];
  /** Sections without a hash: memory created before the CLI. */
  unstamped_sections: number;
  /** Claude Code sessions closed leaving unrecorded commits (noted by the session-end hook). */
  unwrapped_sessions: UnwrappedSession[];
  /** The Claude Code session the command was run from, if the hook noted its start. */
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
  let basis: MemoryStatus['coverage_basis'] = 'none';
  if (head) {
    if (covered && covered !== 'none' && isAncestor(root, covered)) {
      pending = commitsIn(root, [`${covered}..HEAD`]);
      basis = 'commit';
    } else if (coveredDate) {
      // The recorded hash is no longer in the history (rebase, amend, squash): fall back on the date.
      pending = commitsIn(root, [`--since=${coveredDate}T00:00:00`]);
      basis = 'date';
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
    // The journal is history: an old entry may reference a file that was later deleted.
    if (file !== 'JOURNAL.md') for (const ref of refs.broken) result.broken_refs.push({ file, ref });
    for (const ref of refs.untracked) result.untracked_refs.push({ file, ref });
    for (const section of doc.sections) {
      if (section.kind === 'plain') continue;
      if (!section.attrs.hash) result.unstamped_sections++;
      const why = protection(section);
      if (why) result.protected_sections.push({ file, id: section.attrs.id ?? `entry ${entryDate(section) ?? '?'}`, reason: why });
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
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  console.log(`${pc.bold('Repo:')}        ${s.root}  (${s.branch ?? '?'} @ ${s.head ?? 'no commits'})`);
  if (!s.memory) {
    console.log(`${pc.bold('Memory:')}      none. Create it with /pullmino-bootstrap or \`pullmino init\`.`);
    return;
  }
  const m = s.memory;
  console.log(`${pc.bold('Memory:')}      ${m.dir}  (${m.mode} mode, id ${m.id}, language ${m.language})`);
  if (m.missing_files.length) console.log(pc.yellow(`Missing:     ${m.missing_files.join(', ')}`));
  const basis = m.coverage_basis === 'date' ? pc.yellow(' [by date: the recorded commit is no longer in the history]') : '';
  console.log(`${pc.bold('Covered:')}     up to ${m.last_covered_commit ?? '—'} of ${m.last_entry_date ?? '—'}${basis}`);
  const fresh = m.pending_commits.length === 0;
  console.log(`${pc.bold('To cover:')}    ${(fresh ? pc.green : pc.yellow)(plural(m.pending_commits.length, 'commit'))}, ${plural(m.uncommitted_files, 'uncommitted file')}`);
  for (const c of m.pending_commits.slice(0, 30)) console.log(`  ${pc.dim(c.hash)} ${c.date} ${c.subject}`);
  if (m.pending_commits.length > 30) console.log(`  … ${m.pending_commits.length - 30} more`);
  const since = m.commits_since_last_tour ? `  (${plural(m.commits_since_last_tour.length, 'commit')} since then)` : '';
  console.log(`${pc.bold('Last tour:')}   ${m.last_tour ?? 'never'}${since}`);
  if (m.unwrapped_sessions.length) {
    console.log(pc.yellow('Sessions closed without a wrap:'));
    for (const u of m.unwrapped_sessions) console.log(`  ${u.ended_at.slice(0, 10)}  ${plural(u.commits, 'unrecorded commit')}  ${pc.dim(`(${u.from ?? 'start'}..${u.to})`)}`);
  }
  if (m.broken_refs.length) {
    console.log(pc.red('Referenced files that no longer exist:'));
    groupByRef(m.broken_refs).forEach((l) => console.log(l));
  }
  if (m.untracked_refs.length) {
    console.log(pc.yellow('Referenced files that git does not track (they exist only in this working copy):'));
    groupByRef(m.untracked_refs).forEach((l) => console.log(l));
  }
  if (m.protected_sections.length) {
    console.log(pc.yellow('Protected sections (not to be overwritten without asking):'));
    for (const p of m.protected_sections) {
      console.log(`  ${p.file}#${p.id}  ${pc.dim(p.reason === 'manual' ? 'marked manual' : 'edited by hand')}`);
    }
  }
  if (m.unstamped_sections) {
    console.log(pc.dim(`${plural(m.unstamped_sections, 'section')} without a hash (memory created before the CLI): \`pullmino stamp\` protects them.`));
  }
  if (!s.git_identity.name || !s.git_identity.email) {
    console.log(pc.yellow('Git author not configured: set `git config user.name` and `user.email` before committing the memory.'));
  }
}

export const memoryExists = (dir: string) => fs.existsSync(dir);
