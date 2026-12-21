import pc from 'picocolors';
import { requireMemory, readLocalState, writeLocalState, type MemoryFile, type Target } from '../core/project.js';
import { commitsIn, headShort, type Commit } from '../git/git.js';
import { loadMemoryFiles, type LoadedFile } from '../memory/load.js';
import { entryDate, type Section } from '../memory/sections.js';
import { renderMarkdown } from '../ui/markdown.js';
import { getStatus, type MemoryStatus } from './status.js';

export interface TourOptions extends Target {
  short?: boolean;
  /** Data o commit da cui contare i cambiamenti, al posto dell'ultimo tour. */
  since?: string;
  /** Non registrare la visita. */
  noRecord?: boolean;
}

/** Registra la visita senza comporre il briefing (lo usa la skill del tour). */
export function recordVisit(target: Target = {}): string {
  const { root, memory } = requireMemory(target);
  const now = new Date().toISOString();
  writeLocalState(memory.config.id, { ...readLocalState(memory.config.id), last_tour: now, last_tour_commit: headShort(root) });
  return now;
}

export interface TourPart {
  key: 'in-breve' | 'come-e-fatto' | 'dove-eri-rimasto' | 'cosa-e-cambiato' | 'attenzione' | 'da-leggere';
  title: string;
  markdown: string;
}

export interface Tour {
  name: string;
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

/** Tutte le sezioni di un file, per le memorie che non usano gli id dei modelli. */
function whole(files: Map<MemoryFile, LoadedFile>, file: MemoryFile, max = Infinity): string {
  const doc = files.get(file)?.doc;
  if (!doc) return '';
  return doc.sections
    .slice(0, max)
    .map((s) => `**${s.title}**\n${body(s)}`)
    .join('\n\n');
}

function commitList(commits: Commit[], max = 15): string {
  const shown = commits.slice(0, max).map((c) => `- ${c.date} ${c.subject} (\`${c.hash}\`)`);
  if (commits.length > max) shown.push(`- … altri ${commits.length - max}`);
  return shown.join('\n');
}

export function buildTour(options: TourOptions = {}): Tour {
  const { root, memory } = requireMemory(options);
  const status = getStatus(options).memory;
  if (!status) throw new Error('memoria non trovata');
  const files = loadMemoryFiles(memory.dir);
  const parts: TourPart[] = [];
  const push = (key: TourPart['key'], title: string, markdown: string) => {
    if (markdown.trim()) parts.push({ key, title, markdown: markdown.trim() });
  };

  push('in-breve', 'In breve', section(files, 'OVERVIEW.md', 'in-breve', 'avvio') || whole(files, 'OVERVIEW.md', 2));

  const journal = files.get('JOURNAL.md')?.doc.sections.filter((s) => s.kind === 'entry') ?? [];
  // Senza LLM non si può riassumere: delle ultime voci si mostrano solo i primi punti.
  const excerpt = (e: Section, max: number) => {
    const all = body(e).split('\n');
    const cut = all.length > max ? `\n- … altri ${all.length - max} punti in JOURNAL.md` : '';
    return all.slice(0, max).join('\n') + cut;
  };
  const lastEntries = journal
    .slice(0, 2)
    .map((e, i) => `**${e.title}**${e.attrs.source === 'ricostruito' ? ' _(ipotesi)_' : ''}\n${excerpt(e, i === 0 ? 5 : 3)}`)
    .join('\n\n');
  const next = whole(files, 'NEXT.md');

  if (!options.short) {
    push('come-e-fatto', 'Come è fatto', section(files, 'ARCHITECTURE.md', 'mappa') || whole(files, 'ARCHITECTURE.md', 1));
  }
  push('dove-eri-rimasto', 'Dove eri rimasto', [next, lastEntries && `**Ultime sessioni**\n\n${lastEntries}`].filter(Boolean).join('\n\n'));

  if (!options.short) {
    let changed: Commit[] | null = status.commits_since_last_tour;
    let label = status.last_tour ? `dall'ultimo tour (${status.last_tour.slice(0, 10)})` : '';
    if (options.since) {
      const isDate = /^\d{4}-\d{2}-\d{2}/.test(options.since);
      changed = commitsIn(root, isDate ? [`--since=${options.since}`] : [`${options.since}..HEAD`]);
      label = `da ${options.since}`;
    }
    if (changed === null) push('cosa-e-cambiato', "Cosa è cambiato dall'ultima visita", 'È il primo tour di questo progetto: nessun confronto.');
    else if (!changed.length) push('cosa-e-cambiato', "Cosa è cambiato dall'ultima visita", `Nessun commit ${label}.`);
    else push('cosa-e-cambiato', "Cosa è cambiato dall'ultima visita", `${changed.length} commit ${label}:\n${commitList(changed)}`);

    const hotspots = files.get('HOTSPOTS.md')?.doc.sections ?? [];
    push(
      'attenzione',
      'Attenzione a',
      hotspots
        .map((h) => {
          const where = h.body.find((l) => l.startsWith('**Dove:**'))?.replace('**Dove:**', '').trim();
          const careful = h.body.find((l) => l.startsWith('**Attenzione a:**'))?.replace('**Attenzione a:**', '').trim();
          return `- **${h.title}**${where ? ` — ${where}` : ''}${careful ? `\n  ${careful}` : ''}`;
        })
        .join('\n'),
    );
    push('da-leggere', 'Da leggere per primi', section(files, 'ARCHITECTURE.md', 'da-leggere'));
  }

  const state: string[] = [];
  if (status.pending_commits.length) {
    state.push(
      `${status.pending_commits.length} commit non sono ancora nella memoria: questo briefing non li include. Recuperali con /pullmino-wrap.\n${commitList(status.pending_commits, 8)}`,
    );
  }
  if (status.unwrapped_sessions.length) {
    const n = status.unwrapped_sessions.length;
    state.push(`${n === 1 ? 'Una sessione è stata chiusa' : `${n} sessioni sono state chiuse`} senza wrap (${status.unwrapped_sessions.map((u) => u.ended_at.slice(0, 10)).join(', ')}): di quel lavoro la memoria non sa il perché.`);
  }
  if (status.uncommitted_files) state.push(`${status.uncommitted_files} file con modifiche non committate nel repo.`);
  if (status.broken_refs.length) {
    state.push(`La memoria cita file che non esistono più (quella parte è invecchiata): ${[...new Set(status.broken_refs.map((b) => `\`${b.ref}\``))].join(', ')}`);
  }
  if (status.untracked_refs.length) {
    state.push(`La memoria cita file non versionati da git: ${[...new Set(status.untracked_refs.map((u) => `\`${u.ref}\``))].join(', ')}`);
  }
  const top = journal[0];
  if (top) {
    const days = Math.floor((Date.now() - new Date(entryDate(top) ?? Date.now()).getTime()) / 86_400_000);
    if (days > 90) state.push(`L'ultima voce del diario ha ${days} giorni.`);
  }
  if (!state.length) state.push('Memoria aggiornata all\'ultimo commit.');

  if (!options.noRecord) {
    writeLocalState(memory.config.id, {
      ...readLocalState(memory.config.id),
      last_tour: new Date().toISOString(),
      last_tour_commit: headShort(root),
    });
  }
  return { name: memory.config.name, parts, state, status };
}

export function printTour(tour: Tour): void {
  console.log(pc.bold(pc.underline(`🚐 ${tour.name} — giro di rientro`)) + '\n');
  tour.parts.forEach((part, i) => {
    console.log(pc.bold(pc.magenta(`${i + 1}. ${part.title}`)));
    console.log(renderMarkdown(part.markdown) + '\n');
  });
  console.log(pc.bold(pc.magenta('Stato della memoria')));
  for (const line of tour.state) console.log(renderMarkdown(`- ${line}`));
}
