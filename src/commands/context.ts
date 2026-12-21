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
 * Prepares already-filtered data for the agent: no lockfiles, binaries or huge diffs
 * (summed up in one line), no secret files, secrets redacted in the text.
 */
export interface ContextOptions extends Target {
  /** Id of the current Claude Code session (default: the CLAUDE_CODE_SESSION_ID variable). */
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

/** List of the changed files and diff of the useful ones only, within the length limits. */
function diffSection(root: string, diffArgs: string[], options: ContextOptions, userIgnore: string[]): string {
  const skip = makeSkipper(userIgnore);
  const perFile = options.maxLinesPerFile ?? 200;
  let budget = options.maxLinesTotal ?? 2500;
  const changes = numstat(root, diffArgs);
  if (!changes.length) return '_No changes._\n';
  const list: string[] = [];
  const diffs: string[] = [];
  for (const c of changes) {
    const size = c.added === null ? 'binary' : `+${c.added} −${c.deleted}`;
    const why = skip(c.file);
    if (why || c.added === null) {
      list.push(`- \`${c.file}\` (${size}) — content left out: ${why === 'secret' ? 'may contain secrets' : why ? 'generated or ignored file' : 'binary'}`);
      continue;
    }
    list.push(`- \`${c.file}\` (${size})`);
    if (budget <= 0) continue;
    const full = (git(['diff', ...diffArgs, '--', c.file], root) ?? '').split('\n');
    const take = Math.min(perFile, budget, full.length);
    budget -= take;
    const cut = full.length > take ? `\n… (${full.length - take} diff lines left out)` : '';
    diffs.push(`### ${c.file}\n\`\`\`diff\n${full.slice(0, take).join('\n')}${cut}\n\`\`\``);
  }
  if (budget <= 0) diffs.push('_Overall limit reached: the other diffs are left out. Look at the single files if you need them._');
  return `${list.join('\n')}\n\n${diffs.join('\n\n')}\n`;
}

export function contextWrap(options: ContextOptions = {}): string {
  const status = getStatus(options);
  const m = status.memory;
  if (!m) throw new PullminoError('this repo has no memory: use /pullmino-bootstrap.');
  const { root } = status;
  const { memory } = loadProject(options);
  const out: string[] = [`# Wrap context — ${m.name}`, ''];
  out.push(`- Memory: \`${m.dir}\` (${m.mode} mode, language ${m.language})`);
  out.push(`- HEAD: ${status.head ?? 'no commits'} on branch ${status.branch ?? '?'}`);
  out.push(`- Newest journal entry: ${m.last_entry_date ?? '—'}, covers up to ${m.last_covered_commit ?? '—'}${m.coverage_basis === 'date' ? ' (commit no longer in the history: range estimated by date)' : ''}`);
  if (!status.git_identity.name || !status.git_identity.email) {
    out.push('- **Git author not configured**: the memory commit will be refused until `user.name` and `user.email` are set.');
  }

  out.push('', `## Commits to cover (${m.pending_commits.length})`, '');
  if (!m.pending_commits.length) out.push('_None._');
  // The message body is often the only place where the why of a commit is written.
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

  // If the hook noted the start of the session, we know which commits were made here and which elsewhere.
  const session = m.current_session;
  const inSession = session ? sessionCommits(root, session) : null;
  const mine = new Set((inSession ?? []).map((c) => c.hash));
  const outside = inSession ? m.pending_commits.filter((c) => !mine.has(c.hash)) : [];
  const own = inSession ? m.pending_commits.filter((c) => mine.has(c.hash)) : m.pending_commits;

  if (m.pending_commits.length && base) {
    if (!inSession) {
      out.push(...m.pending_commits.map(line), '');
      out.push('_The start of this session is not known (hook not installed, or history rewritten): tell apart yourself the commits that do not come from this session._');
      out.push('', '## Changes in the commits to cover', '', diffSection(root, [base, 'HEAD'], options, ignore));
    } else {
      out.push(`### From this session (${own.length})`, '', ...(own.length ? own.map(line) : ['_None._']), '');
      out.push(`### Made outside this session (${outside.length})`, '');
      if (!outside.length) out.push('_None._');
      else {
        out.push('_They go in a separate journal entry, with provenance `ricostruito`: you do not know the why, you only have the messages._', '');
        out.push(...outside.map(line));
      }
      const cut = session?.head ?? null;
      if (outside.length && cut) out.push('', '## Changes in the commits made outside this session', '', diffSection(root, [base, cut], options, ignore));
      if (own.length) out.push('', '## Changes in the commits of this session', '', diffSection(root, [outside.length && cut ? cut : base, 'HEAD'], options, ignore));
    }
  }
  if (m.unwrapped_sessions.length) {
    out.push('', '## Sessions closed without a wrap', '');
    for (const u of m.unwrapped_sessions) out.push(`- ${u.ended_at.slice(0, 10)}: ${u.commits} unrecorded ${u.commits === 1 ? 'commit' : 'commits'} (\`${u.from ?? 'start'}..${u.to}\`)`);
    out.push('', '_They are among the commits made outside this session. The transcripts (`pullmino sessions`) may tell the why._');
  }
  out.push('');

  out.push('## Uncommitted work', '');
  const porcelain = (git(['status', '--porcelain'], root) ?? '').split('\n').filter((l) => l && !l.slice(3).startsWith('.pullmino/'));
  if (!porcelain.length) out.push('_Nothing._', '');
  else {
    const untracked = porcelain.filter((l) => l.startsWith('??')).map((l) => `- \`${l.slice(3)}\` (new, untracked)`);
    if (untracked.length) out.push(...untracked, '');
    if (status.head) out.push(diffSection(root, ['HEAD'], options, memory?.config.ignore ?? []));
  }

  const files = loadMemoryFiles(m.dir);
  const hints = decisionHints(root, base ?? status.head, m.pending_commits);
  out.push('## Possible decisions to record', '');
  if (!hints.length) out.push('_No clues from the changed files. Choices made out loud in the session still count._', '');
  else {
    out.push(...hints.map((h) => `- ${h}`), '');
    out.push(`_These are clues, not decisions: record only the choices whose why someone will ask about six months from now, and only after confirmation. Next free id: \`${nextDecisionId(files.get('DECISIONS.md'))}\`._`, '');
  }

  const journal = files.get('JOURNAL.md');
  if (journalTooLong(journal)) {
    const months = compactableMonths(journal, options.today ?? new Date().toISOString().slice(0, 10));
    out.push('## Journal to compact', '');
    if (!months.length) out.push('_The journal is over its rough length, but there are no months old enough with more than one entry._', '');
    else {
      out.push('_The journal is over its rough length. Offer the user to sum up these months in one entry each (`journal-compact` operation)._', '');
      for (const month of months) out.push(`- **${month.month}** (${month.entries.length} entries): ${month.entries.map((t) => t.slice(13)).join('; ')}`);
      out.push('');
    }
  }

  out.push('## State of the memory', '');
  const notes: string[] = [];
  for (const b of m.broken_refs) notes.push(`- ${b.file} references a file that no longer exists: \`${b.ref}\``);
  for (const u of m.untracked_refs) notes.push(`- ${u.file} references an untracked file: \`${u.ref}\``);
  for (const p of m.protected_sections) {
    notes.push(`- ${p.file}#${p.id} is protected (${p.reason === 'manual' ? 'marked manual' : 'edited by hand'}): changing it needs the user's yes and \`--force ${p.id}\``);
  }
  out.push(...(notes.length ? notes : ['_Nothing to report._']));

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
  const out: string[] = [`# Bootstrap context — ${path.basename(root)}`, ''];

  if (status.memory) out.push(`> **The memory already exists** in \`${status.memory.dir}\`. Do not regenerate it without an explicit request.`, '');
  out.push(`- Repo: \`${root}\``);
  out.push(`- Remote: ${git(['remote', 'get-url', 'origin'], root)?.replace(/\/\/[^@/]+@/, '//') ?? 'none'}`);
  out.push(`- HEAD: ${status.head ?? 'no commits'} on branch ${status.branch ?? '?'}`);
  const id = gitIdentity(root);
  out.push(`- Git author: ${id.name && id.email ? 'configured' : '**not configured** (needed before committing the memory)'}`);
  out.push(`- Tracked files: ${tracked.length}`);

  out.push('', '## Manifests and configuration found', '');
  const manifests = tracked.filter((f) => MANIFESTS.includes(path.basename(f)) && f.split('/').length <= 3);
  out.push(manifests.length ? manifests.map((f) => `- \`${f}\``).join('\n') : '_None._');
  const hints: string[] = [];
  if (tracked.some((f) => f === 'vercel.json') || fs.existsSync(path.join(root, '.vercel'))) hints.push('vercel');
  if (tracked.some((f) => /\.service$|nginx|Caddyfile/i.test(f))) hints.push('service on a server (systemd/nginx/caddy)');
  if (tracked.some((f) => /^docker-compose\.ya?ml$/.test(f))) hints.push('docker compose');
  if (hints.length) out.push('', `Deploy clues: ${hints.join(', ')}.`);

  out.push('', '## Existing documents', '');
  const docs = tracked.filter((f) => /\.(md|mdx|rst|txt)$/i.test(f) && f.split('/').length <= 2 && !f.startsWith('.pullmino/'));
  out.push(docs.length ? docs.map((f) => `- \`${f}\``).join('\n') : '_None._');

  out.push('', '## Structure (files per folder)', '');
  const dirs = new Map<string, number>();
  for (const f of tracked) {
    if (skip(f)) continue;
    const dir = f.includes('/') ? f.split('/').slice(0, 2).join('/').replace(/\/[^/]*\.[^/]*$/, '') : '.';
    dirs.set(dir, (dirs.get(dir) ?? 0) + 1);
  }
  out.push([...dirs].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([d, n]) => `- \`${d}/\` ${n}`).join('\n'));

  out.push('', '## Largest files (lines)', '');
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
  out.push(sizes.map((s) => `- \`${s.f}\` ${s.n}`).join('\n') || '_None._');

  out.push('', '## Most changed files (number of commits)', '');
  const churn = new Map<string, number>();
  for (const f of (git(['log', '--format=', '--name-only'], root) ?? '').split('\n')) {
    if (f && !skip(f) && !f.startsWith('.pullmino/')) churn.set(f, (churn.get(f) ?? 0) + 1);
  }
  out.push([...churn].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([f, n]) => `- \`${f}\` ${n}`).join('\n') || '_None._');

  out.push('', '## History (oldest first)', '');
  const log = (git(['log', '--reverse', '--format=%h %cs %s'], root) ?? '').split('\n').filter(Boolean);
  const maxLog = 400;
  out.push(log.length ? log.slice(-maxLog).map((l) => `- ${l}`).join('\n') : '_No commits._');
  if (log.length > maxLog) out.push(`\n_(showing the last ${maxLog} of ${log.length} commits)_`);

  out.push('', '## TODO, FIXME, HACK in the code', '');
  const todos = (git(['grep', '-n', '-I', '-E', '\\b(TODO|FIXME|HACK|XXX)\\b', '--', '.', ':(exclude).pullmino', ':(exclude)*.md'], root) ?? '')
    .split('\n')
    .filter((l) => l && !skip(l.split(':')[0] ?? ''));
  out.push(todos.length ? todos.slice(0, 60).map((l) => `- ${l.slice(0, 200)}`).join('\n') : '_None._');
  if (todos.length > 60) out.push(`\n_(${todos.length - 60} more left out)_`);

  out.push('', '## Unmerged branches and uncommitted work', '');
  const branches = (git(['branch', '-a', '--no-merged'], root) ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  out.push(branches.length ? branches.map((b) => `- unmerged branch: ${b}`).join('\n') : '- No unmerged branches.');
  const dirty = (git(['status', '--porcelain'], root) ?? '').split('\n').filter(Boolean);
  out.push(dirty.length ? `- ${dirty.length} ${dirty.length === 1 ? 'file' : 'files'} with uncommitted changes:\n${dirty.slice(0, 30).map((l) => `  - ${l}`).join('\n')}` : '- No uncommitted changes.');

  out.push('', '## Claude Code session transcripts', '');
  const sessions = listSessions(root);
  out.push(
    sessions.length
      ? sessions.map((s) => `- ${s.date} ${s.kb} KB \`${s.file}\``).join('\n') + '\n\nRead what the user wrote with `pullmino sessions show <file>`.'
      : '_None: for the why of the choices there are the documents, the PRs and the interview._',
  );

  return redactSecrets(out.join('\n') + '\n').text;
}
