import pc from 'picocolors';
import { requireMemory, readLocalState, writeLocalState, type MemoryFile, type Target } from '../core/project.js';
import { commitsIn, headShort, type Commit } from '../git/git.js';
import { HOTSPOT_LABELS, memoryText, type MemoryText } from '../memory/lang.js';
import { loadMemoryFiles, type LoadedFile } from '../memory/load.js';
import { entryDate, type Section } from '../memory/sections.js';
import { renderMarkdown } from '../ui/markdown.js';
import { getStatus, type MemoryStatus } from './status.js';

export interface TourOptions extends Target {
  short?: boolean;
  /** Date or commit to count the changes from, instead of the last tour. */
  since?: string;
  /** Do not record the visit. */
  noRecord?: boolean;
}

/** Records the visit without building the briefing (used by the tour skill). */
export function recordVisit(target: Target = {}): string {
  const { root, memory } = requireMemory(target);
  const now = new Date().toISOString();
  writeLocalState(memory.config.id, { ...readLocalState(memory.config.id), last_tour: now, last_tour_commit: headShort(root) });
  return now;
}

export interface TourPart {
  /** Stable identifiers, read by the tour skill: they do not change with the language. */
  key: 'in-breve' | 'come-e-fatto' | 'dove-eri-rimasto' | 'cosa-e-cambiato' | 'attenzione' | 'da-leggere';
  title: string;
  markdown: string;
}

export interface Tour {
  name: string;
  /** The memory's language: titles and state lines are written in it. */
  language: string;
  parts: TourPart[];
  state: string[];
  status: MemoryStatus;
}

const body = (s: Section | null | undefined) => (s ? s.body.join('\n').trim() : '');

function section(files: Map<MemoryFile, LoadedFile>, file: MemoryFile, ...ids: string[]): string {
  const doc = files.get(file)?.doc;
  if (!doc) return '';
  return ids
    .map((id) => body(doc.sections.find((s) => s.kind === 'id' && s.attrs.id === id)))
    .filter(Boolean)
    .join('\n\n');
}

/** All the sections of a file, for memories that do not use the template ids. */
function whole(files: Map<MemoryFile, LoadedFile>, file: MemoryFile, max = Infinity): string {
  const doc = files.get(file)?.doc;
  if (!doc) return '';
  return doc.sections
    .slice(0, max)
    .map((s) => `**${s.title}**\n${body(s)}`)
    .join('\n\n');
}

function commitList(t: MemoryText, commits: Commit[], max = 15): string {
  const shown = commits.slice(0, max).map((c) => `- ${c.date} ${c.subject} (\`${c.hash}\`)`);
  if (commits.length > max) shown.push(t.tour.moreCommits(commits.length - max));
  return shown.join('\n');
}

/** The value of a labelled line (`**Where:** …`), whatever the language of the label. */
function labelled(lines: string[], labels: string[]): string | undefined {
  for (const line of lines) {
    const label = labels.find((l) => line.startsWith(l));
    if (label) return line.slice(label.length).trim();
  }
  return undefined;
}

export function buildTour(options: TourOptions = {}): Tour {
  const { root, memory } = requireMemory(options);
  const status = getStatus(options).memory;
  if (!status) throw new Error('memory not found');
  const t = memoryText(memory.config.language);
  const files = loadMemoryFiles(memory.dir);
  const parts: TourPart[] = [];
  const push = (key: TourPart['key'], title: string, markdown: string) => {
    if (markdown.trim()) parts.push({ key, title, markdown: markdown.trim() });
  };

  push('in-breve', t.tour.inShort, section(files, 'OVERVIEW.md', 'in-breve', 'avvio') || whole(files, 'OVERVIEW.md', 2));

  const journal = files.get('JOURNAL.md')?.doc.sections.filter((s) => s.kind === 'entry') ?? [];
  // Without an LLM there is no summarizing: of the last entries only the first points are shown.
  const excerpt = (e: Section, max: number) => {
    const all = body(e).split('\n');
    const cut = all.length > max ? `\n${t.tour.morePoints(all.length - max)}` : '';
    return all.slice(0, max).join('\n') + cut;
  };
  const lastEntries = journal
    .slice(0, 2)
    .map((e, i) => `**${e.title}**${e.attrs.source === 'ricostruito' ? ` _(${t.tour.hypothesis})_` : ''}\n${excerpt(e, i === 0 ? 5 : 3)}`)
    .join('\n\n');
  const next = whole(files, 'NEXT.md');

  if (!options.short) {
    push('come-e-fatto', t.tour.howBuilt, section(files, 'ARCHITECTURE.md', 'mappa') || whole(files, 'ARCHITECTURE.md', 1));
  }
  push('dove-eri-rimasto', t.tour.whereLeft, [next, lastEntries && `**${t.tour.lastSessions}**\n\n${lastEntries}`].filter(Boolean).join('\n\n'));

  if (!options.short) {
    let changed: Commit[] | null = status.commits_since_last_tour;
    let label = status.last_tour ? t.tour.sinceLastTour(status.last_tour.slice(0, 10)) : '';
    if (options.since) {
      const isDate = /^\d{4}-\d{2}-\d{2}/.test(options.since);
      changed = commitsIn(root, isDate ? [`--since=${options.since}`] : [`${options.since}..HEAD`]);
      label = t.tour.since(options.since);
    }
    if (changed === null) push('cosa-e-cambiato', t.tour.changed, t.tour.firstTour);
    else if (!changed.length) push('cosa-e-cambiato', t.tour.changed, t.tour.noCommits(label));
    else push('cosa-e-cambiato', t.tour.changed, `${t.tour.commits(changed.length, label)}\n${commitList(t, changed)}`);

    const hotspots = files.get('HOTSPOTS.md')?.doc.sections ?? [];
    push(
      'attenzione',
      t.tour.watchOut,
      hotspots
        .map((h) => {
          const where = labelled(h.body, HOTSPOT_LABELS.where);
          const careful = labelled(h.body, HOTSPOT_LABELS.watchOut);
          return `- **${h.title}**${where ? ` — ${where}` : ''}${careful ? `\n  ${careful}` : ''}`;
        })
        .join('\n'),
    );
    push('da-leggere', t.tour.readFirst, section(files, 'ARCHITECTURE.md', 'da-leggere'));
  }

  const state: string[] = [];
  if (status.pending_commits.length) {
    state.push(`${t.tour.uncovered(status.pending_commits.length)}\n${commitList(t, status.pending_commits, 8)}`);
  }
  if (status.unwrapped_sessions.length) {
    const n = status.unwrapped_sessions.length;
    state.push(t.tour.unwrapped(n, status.unwrapped_sessions.map((u) => u.ended_at.slice(0, 10)).join(', ')));
  }
  if (status.uncommitted_files) state.push(t.tour.uncommitted(status.uncommitted_files));
  if (status.broken_refs.length) {
    state.push(t.tour.brokenRefs([...new Set(status.broken_refs.map((b) => `\`${b.ref}\``))].join(', ')));
  }
  if (status.untracked_refs.length) {
    state.push(t.tour.untrackedRefs([...new Set(status.untracked_refs.map((u) => `\`${u.ref}\``))].join(', ')));
  }
  const top = journal[0];
  if (top) {
    const days = Math.floor((Date.now() - new Date(entryDate(top) ?? Date.now()).getTime()) / 86_400_000);
    if (days > 90) state.push(t.tour.oldJournal(days));
  }
  if (!state.length) state.push(t.tour.upToDate);

  if (!options.noRecord) {
    writeLocalState(memory.config.id, {
      ...readLocalState(memory.config.id),
      last_tour: new Date().toISOString(),
      last_tour_commit: headShort(root),
    });
  }
  return { name: memory.config.name, language: memory.config.language, parts, state, status };
}

export function printTour(tour: Tour): void {
  const t = memoryText(tour.language);
  console.log(pc.bold(pc.underline(t.tour.header(tour.name))) + '\n');
  tour.parts.forEach((part, i) => {
    console.log(pc.bold(pc.magenta(`${i + 1}. ${part.title}`)));
    console.log(renderMarkdown(part.markdown) + '\n');
  });
  console.log(pc.bold(pc.magenta(t.tour.memoryState)));
  for (const line of tour.state) console.log(renderMarkdown(`- ${line}`));
}
