import fs from 'node:fs';
import path from 'node:path';
import { git, type Commit } from '../git/git.js';
import { LINE_LIMITS, type LoadedFile } from '../memory/load.js';
import { COMPACT_AFTER_DAYS } from '../memory/ops.js';
import { entryDate } from '../memory/sections.js';

/**
 * Deterministic clues for the wrap. They decide nothing: they point the agent to the changes that
 * usually hide a choice ("why is it like this?"), and to the parts of the journal that can be compacted.
 */

const OTHER_MANIFESTS = /(^|\/)(pyproject\.toml|Pipfile|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|Gemfile|composer\.json)$/;
const REQUIREMENTS = /(^|\/)requirements[^/]*\.txt$/;
const SCHEMA = /(^|\/)(migrations?|alembic|prisma)\/|\.sql$|(^|\/)schema\.(prisma|sql|rb)$/i;
const DEPLOY = /(^|\/)(Dockerfile[^/]*|docker-compose[^/]*\.ya?ml|vercel\.json|netlify\.toml|fly\.toml|Procfile|Caddyfile)$|\.service$|\.timer$|nginx[^/]*\.conf$|^\.github\/workflows\//i;
/** Words that point to a replacement or something given up, in Italian and English commit messages. */
const CHOICE_WORDS =
  /\b(sostitui\w*|rimpiazz\w*|migra\w*|passat[oaie] a|passaggio a|invece d[ie]|al posto d[ie]|abbandon\w*|rimoss[oaie]|rinunci\w*|replac\w*|switch\w*|instead of|drop(ped|s)?|remov\w*|deprecat\w*)\b/i;

interface Change {
  status: string;
  file: string;
}

function changesSince(root: string, base: string | null): Change[] {
  const changes: Change[] = [];
  if (base) {
    const out = git(['diff', '--name-status', '--no-renames', base, '--', '.', ':(exclude).pullmino'], root) ?? '';
    for (const line of out.split('\n').filter(Boolean)) {
      const [status = '', ...rest] = line.split('\t');
      changes.push({ status: status.charAt(0), file: rest.join('\t') });
    }
  }
  const untracked = git(['ls-files', '--others', '--exclude-standard', '--', '.', ':(exclude).pullmino'], root) ?? '';
  for (const file of untracked.split('\n').filter(Boolean)) changes.push({ status: 'A', file });
  return changes;
}

const quote = (items: string[], max = 8) =>
  items.slice(0, max).map((i) => `\`${i}\``).join(', ') + (items.length > max ? ` and ${items.length - max} more` : '');

function diffNames(before: Set<string>, after: Set<string>): { added: string[]; removed: string[] } {
  return { added: [...after].filter((n) => !before.has(n)).sort(), removed: [...before].filter((n) => !after.has(n)).sort() };
}

function npmDeps(text: string | null): Set<string> {
  try {
    const pkg = JSON.parse(text ?? '{}') as Record<string, Record<string, string> | undefined>;
    return new Set(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((k) => Object.keys(pkg[k] ?? {})));
  } catch {
    return new Set();
  }
}

function pipDeps(text: string | null): Set<string> {
  return new Set(
    (text ?? '')
      .split('\n')
      .map((l) => l.split('#')[0]?.trim() ?? '')
      .filter((l) => l && !l.startsWith('-'))
      .map((l) => (l.split(/[\s=<>~!;[]/)[0] ?? '').toLowerCase())
      .filter(Boolean),
  );
}

const readNow = (root: string, file: string) => {
  try {
    return fs.readFileSync(path.join(root, file), 'utf8');
  } catch {
    return null;
  }
};

/** Changes that often correspond to a decision to record. `base` is the last covered commit. */
export function decisionHints(root: string, base: string | null, pending: Commit[]): string[] {
  const hints: string[] = [];
  const changes = changesSince(root, base);
  const before = (file: string) => (base ? git(['show', `${base}:${file}`], root) : null);

  for (const c of changes) {
    const isNpm = /(^|\/)package\.json$/.test(c.file);
    if (isNpm || REQUIREMENTS.test(c.file)) {
      const parse = isNpm ? npmDeps : pipDeps;
      const d = diffNames(parse(c.status === 'A' ? null : before(c.file)), parse(c.status === 'D' ? null : readNow(root, c.file)));
      if (d.added.length) hints.push(`Dependencies added in \`${c.file}\`: ${d.added.slice(0, 12).join(', ')}${d.added.length > 12 ? '…' : ''}.`);
      if (d.removed.length) hints.push(`Dependencies removed from \`${c.file}\`: ${d.removed.slice(0, 12).join(', ')}${d.removed.length > 12 ? '…' : ''}.`);
    } else if (OTHER_MANIFESTS.test(c.file)) {
      hints.push(`\`${c.file}\` changed: check whether the dependencies changed.`);
    }
  }

  const schema = changes.filter((c) => c.status === 'A' && SCHEMA.test(c.file)).map((c) => c.file);
  if (schema.length) hints.push(`Data schema: new files ${quote(schema)}.`);

  const deploy = changes.filter((c) => DEPLOY.test(c.file)).map((c) => c.file);
  if (deploy.length) hints.push(`Deploy and infrastructure: changed ${quote(deploy)}.`);

  // Folders created or removed: usually a new module or something given up.
  const topmost = (dirs: string[]) => [...new Set(dirs)].sort().filter((d, _, all) => !all.some((o) => o !== d && d.startsWith(`${o}/`)));
  const existedAtBase = (dir: string) => !!base && git(['cat-file', '-e', `${base}:${dir}`], root) !== null;
  const dirsOf = (status: string) => changes.filter((c) => c.status === status && c.file.includes('/')).map((c) => path.dirname(c.file));
  const newDirs = topmost(
    dirsOf('A').flatMap((dir) => {
      // Go up to the highest folder that did not exist before.
      let top: string | null = null;
      for (let d = dir; d !== '.'; d = path.dirname(d)) if (!existedAtBase(d)) top = d;
      return top ? [top] : [];
    }),
  );
  if (base && newDirs.length) hints.push(`New folders: ${quote(newDirs.map((d) => `${d}/`))}.`);
  const goneDirs = topmost(
    dirsOf('D').flatMap((dir) => {
      let top: string | null = null;
      for (let d = dir; d !== '.'; d = path.dirname(d)) if (!fs.existsSync(path.join(root, d))) top = d;
      return top ? [top] : [];
    }),
  );
  if (goneDirs.length) hints.push(`Removed folders: ${goneDirs.map((d) => `${d}/`).join(', ')}.`);
  const goneFiles = changes.filter((c) => c.status === 'D' && !goneDirs.some((d) => c.file.startsWith(`${d}/`))).map((c) => c.file);
  if (goneFiles.length) hints.push(`Removed files: ${goneFiles.slice(0, 8).join(', ')}${goneFiles.length > 8 ? ` and ${goneFiles.length - 8} more` : ''}.`);

  for (const c of pending) {
    if (CHOICE_WORDS.test(c.subject)) hints.push(`Commit \`${c.hash}\` talks about a replacement or something given up: "${c.subject}".`);
  }
  return hints;
}

/** The next free number for a DECISIONS.md entry. */
export function nextDecisionId(decisions: LoadedFile | undefined): string {
  const numbers = (decisions?.doc.sections ?? []).map((s) => Number(s.attrs.id?.match(/^d-(\d+)$/)?.[1] ?? 0));
  return `d-${String(Math.max(0, ...numbers) + 1).padStart(3, '0')}`;
}

export const compactCutoff = (today: string) => new Date(new Date(today).getTime() - COMPACT_AFTER_DAYS * 86_400_000).toISOString().slice(0, 10);

export interface CompactableMonth {
  month: string;
  entries: string[];
}

/** Journal months that can be compacted: at least two entries, all older than the limit. */
export function compactableMonths(journal: LoadedFile | undefined, today: string): CompactableMonth[] {
  if (!journal) return [];
  const cutoff = compactCutoff(today);
  const months = new Map<string, string[]>();
  for (const s of journal.doc.sections) {
    const date = s.kind === 'entry' ? entryDate(s) : null;
    if (!date) continue;
    months.set(date.slice(0, 7), [...(months.get(date.slice(0, 7)) ?? []), s.title]);
  }
  return [...months]
    .filter(([, entries]) => entries.length >= 2 && entries.every((t) => t.slice(0, 10) < cutoff))
    .map(([month, entries]) => ({ month, entries }));
}

export const journalTooLong = (journal: LoadedFile | undefined) =>
  !!journal && journal.text.split('\n').length - 1 > LINE_LIMITS['JOURNAL.md'];
