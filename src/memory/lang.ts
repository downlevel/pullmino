/**
 * Text that follows the memory's language (`language` in config.yml): what ends up in the memory
 * or in the user's repo, and the tour briefing, which is a document about the memory.
 * The CLI's own messages are in English and are not here.
 */

export type MemoryLanguage = 'en' | 'it';

/** The memory languages PullMino has text for. Any other language falls back to English. */
export function memoryLanguage(language: string | undefined): MemoryLanguage {
  return language?.toLowerCase().startsWith('it') ? 'it' : 'en';
}

export interface MemoryText {
  /** Title of a compacted journal entry, when the agent gives none. */
  compactTitle: (month: number, year: string) => string;
  claudeMd: {
    heading: string;
    readPublic: string;
    readPrivate: string;
    rules: string;
  };
  tour: {
    header: (name: string) => string;
    inShort: string;
    howBuilt: string;
    whereLeft: string;
    lastSessions: string;
    hypothesis: string;
    morePoints: (n: number) => string;
    moreCommits: (n: number) => string;
    changed: string;
    sinceLastTour: (date: string) => string;
    since: (ref: string) => string;
    firstTour: string;
    noCommits: (label: string) => string;
    commits: (n: number, label: string) => string;
    watchOut: string;
    readFirst: string;
    memoryState: string;
    uncovered: (n: number) => string;
    unwrapped: (n: number, dates: string) => string;
    uncommitted: (n: number) => string;
    brokenRefs: (refs: string) => string;
    untrackedRefs: (refs: string) => string;
    oldJournal: (days: number) => string;
    upToDate: string;
  };
}

const MONTHS_IT = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const EN: MemoryText = {
  compactTitle: (month, year) => `Summary of ${MONTHS_EN[month - 1]} ${year}`,
  claudeMd: {
    heading: '## Project memory (PullMino)',
    readPublic: 'Before working, read the project memory: `.pullmino/OVERVIEW.md`, `.pullmino/ARCHITECTURE.md` and `.pullmino/NEXT.md`.',
    readPrivate: 'Before working, run `/pullmino-tour --short`.',
    rules: "Do not edit the memory files while working. At the end of the session, if you changed the project, run `/pullmino-wrap`.",
  },
  tour: {
    header: (name) => `🚐 ${name} — re-entry tour`,
    inShort: 'In short',
    howBuilt: 'How it is built',
    whereLeft: 'Where you left off',
    lastSessions: 'Last sessions',
    hypothesis: 'hypothesis',
    morePoints: (n) => `- … ${n} more points in JOURNAL.md`,
    moreCommits: (n) => `- … ${n} more`,
    changed: 'What changed since the last visit',
    sinceLastTour: (date) => `since the last tour (${date})`,
    since: (ref) => `since ${ref}`,
    firstTour: 'This is the first tour of this project: nothing to compare.',
    noCommits: (label) => `No commits ${label}.`,
    commits: (n, label) => `${n} ${n === 1 ? 'commit' : 'commits'} ${label}:`,
    watchOut: 'Watch out for',
    readFirst: 'Read these first',
    memoryState: 'State of the memory',
    uncovered: (n) => `${n === 1 ? 'One commit is' : `${n} commits are`} not in the memory yet: this briefing does not include them. Catch up with /pullmino-wrap.`,
    unwrapped: (n, dates) =>
      `${n === 1 ? 'One session was' : `${n} sessions were`} closed without a wrap (${dates}): the memory does not know the why of that work.`,
    uncommitted: (n) => `${n} ${n === 1 ? 'file' : 'files'} with uncommitted changes in the repo.`,
    brokenRefs: (refs) => `The memory references files that no longer exist (that part has aged): ${refs}`,
    untrackedRefs: (refs) => `The memory references files that git does not track: ${refs}`,
    oldJournal: (days) => `The newest journal entry is ${days} days old.`,
    upToDate: 'Memory up to date with the latest commit.',
  },
};

const IT: MemoryText = {
  compactTitle: (month, year) => `Riassunto di ${MONTHS_IT[month - 1]} ${year}`,
  claudeMd: {
    heading: '## Memoria del progetto (PullMino)',
    readPublic: 'Prima di lavorare leggi la memoria del progetto: `.pullmino/OVERVIEW.md`, `.pullmino/ARCHITECTURE.md` e `.pullmino/NEXT.md`.',
    readPrivate: 'Prima di lavorare esegui `/pullmino-tour --short`.',
    rules: 'Non modificare i file di memoria durante il lavoro. A fine sessione, se hai fatto modifiche al progetto, esegui `/pullmino-wrap`.',
  },
  tour: {
    header: (name) => `🚐 ${name} — giro di rientro`,
    inShort: 'In breve',
    howBuilt: 'Come è fatto',
    whereLeft: 'Dove eri rimasto',
    lastSessions: 'Ultime sessioni',
    hypothesis: 'ipotesi',
    morePoints: (n) => `- … altri ${n} punti in JOURNAL.md`,
    moreCommits: (n) => `- … altri ${n}`,
    changed: "Cosa è cambiato dall'ultima visita",
    sinceLastTour: (date) => `dall'ultimo tour (${date})`,
    since: (ref) => `da ${ref}`,
    firstTour: 'È il primo tour di questo progetto: nessun confronto.',
    noCommits: (label) => `Nessun commit ${label}.`,
    commits: (n, label) => `${n} commit ${label}:`,
    watchOut: 'Attenzione a',
    readFirst: 'Da leggere per primi',
    memoryState: 'Stato della memoria',
    uncovered: (n) => `${n} commit non sono ancora nella memoria: questo briefing non li include. Recuperali con /pullmino-wrap.`,
    unwrapped: (n, dates) =>
      `${n === 1 ? 'Una sessione è stata chiusa' : `${n} sessioni sono state chiuse`} senza wrap (${dates}): di quel lavoro la memoria non sa il perché.`,
    uncommitted: (n) => `${n} file con modifiche non committate nel repo.`,
    brokenRefs: (refs) => `La memoria cita file che non esistono più (quella parte è invecchiata): ${refs}`,
    untrackedRefs: (refs) => `La memoria cita file non versionati da git: ${refs}`,
    oldJournal: (days) => `L'ultima voce del diario ha ${days} giorni.`,
    upToDate: "Memoria aggiornata all'ultimo commit.",
  },
};

export function memoryText(language: string | undefined): MemoryText {
  return memoryLanguage(language) === 'it' ? IT : EN;
}

/** Labels of the HOTSPOTS.md entries, in every language: the tour reads them whatever the memory's language. */
export const HOTSPOT_LABELS = {
  where: ['**Where:**', '**Dove:**'],
  watchOut: ['**Watch out for:**', '**Attenzione a:**'],
};

/** Headings of the CLAUDE.md section in every language, to recognize a section that is already there. */
export const CLAUDE_MD_HEADINGS = [EN.claudeMd.heading, IT.claudeMd.heading];
