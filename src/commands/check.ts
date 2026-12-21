import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { requireMemory, type MemoryFile, type Target } from '../core/project.js';
import { git } from '../git/git.js';
import { LINE_LIMITS, loadMemoryFiles } from '../memory/load.js';
import { checkRefs } from '../memory/refs.js';
import { entryDate } from '../memory/sections.js';
import { redactSecrets } from '../safety/secrets.js';
import { getStatus } from './status.js';

export interface Finding {
  level: 'errore' | 'avviso';
  code: string;
  file?: MemoryFile;
  message: string;
}

export interface CheckReport {
  ok: boolean;
  findings: Finding[];
}

export interface CheckOptions extends Target {
  /** Commit sull'area di una sezione oltre i quali la si considera invecchiata. */
  stale?: number;
  today?: string;
}

/** File di cui ha senso misurare l'invecchiamento: descrivono lo stato attuale, non la storia. */
const LIVING: MemoryFile[] = ['OVERVIEW.md', 'ARCHITECTURE.md', 'HOTSPOTS.md'];

export function runCheck(options: CheckOptions = {}): CheckReport {
  const { root, memory } = requireMemory(options);
  const status = getStatus(options).memory;
  if (!status) throw new Error('memoria non trovata');
  const files = loadMemoryFiles(memory.dir);
  const findings: Finding[] = [];
  const add = (level: Finding['level'], code: string, message: string, file?: MemoryFile) =>
    findings.push({ level, code, message, ...(file ? { file } : {}) });

  for (const file of status.missing_files) add('errore', 'file-mancante', `manca ${file}`, file);

  for (const [file, { text, doc }] of files) {
    const ids = new Set<string>();
    for (const section of doc.sections) {
      if (section.kind === 'plain') {
        add('avviso', 'senza-ancora', `la sezione "${section.title}" non ha un'ancora: PullMino non la gestisce`, file);
      } else if (section.kind === 'id') {
        const id = section.attrs.id ?? '';
        if (ids.has(id)) add('errore', 'id-duplicato', `id "${id}" usato da più sezioni`, file);
        ids.add(id);
      } else {
        if (!section.attrs.head) add('errore', 'voce-senza-head', `la voce "${section.title}" non registra l'HEAD`, file);
        if (!entryDate(section)) add('errore', 'voce-senza-data', `la voce "${section.title}" non inizia con una data AAAA-MM-GG`, file);
      }
    }
    if (file === 'JOURNAL.md' && doc.sections.some((s) => s.kind !== 'entry')) {
      add('avviso', 'diario-misto', 'il diario contiene sezioni che non sono voci', file);
    }
    const secrets = redactSecrets(text).found;
    if (secrets.length) add('errore', 'segreto', `possibile segreto nella memoria (${[...new Set(secrets)].join(', ')})`, file);

    const limit = LINE_LIMITS[file];
    if (file === 'DECISIONS.md') {
      for (const s of doc.sections) {
        if (s.body.length > limit + 2) add('avviso', 'troppo-lungo', `la voce "${s.title}" supera le ${limit} righe`, file);
      }
    } else if (text.split('\n').length - 1 > limit) {
      add('avviso', 'troppo-lungo', `${text.split('\n').length - 1} righe, oltre le ${limit} indicative`, file);
    }
  }

  for (const b of status.broken_refs) add('errore', 'riferimento-rotto', `cita un file che non esiste più: ${b.ref}`, b.file);
  // Un avviso per file citato, non uno per ogni punto in cui compare.
  const untracked = new Map<string, string[]>();
  for (const u of status.untracked_refs) untracked.set(u.ref, [...(untracked.get(u.ref) ?? []), u.file.replace('.md', '')]);
  for (const [ref, where] of untracked) {
    add('avviso', 'non-versionato', `${ref} è citato nella memoria (${where.join(', ')}) ma git non lo versiona`);
  }
  for (const p of status.protected_sections) {
    if (p.reason === 'edited') add('avviso', 'modificata-a-mano', `la sezione "${p.id}" è stata modificata a mano: PullMino non la sovrascrive`, p.file);
  }
  if (status.unstamped_sections) {
    add('avviso', 'senza-hash', `${status.unstamped_sections} sezioni senza hash: \`pullmino stamp\` attiva la protezione delle modifiche manuali`);
  }
  if (status.pending_commits.length) {
    add('avviso', 'memoria-indietro', `${status.pending_commits.length} commit non ancora registrati nella memoria: serve un /pullmino-wrap`);
  }
  for (const u of status.unwrapped_sessions) {
    add('avviso', 'sessione-senza-wrap', `la sessione chiusa il ${u.ended_at.slice(0, 10)} ha lasciato ${u.commits} commit non registrati: la memoria non ne conosce il perché`);
  }
  if (status.coverage_basis === 'data') {
    add('avviso', 'storia-riscritta', `il commit ${status.last_covered_commit} registrato nel diario non è più nella storia: copertura stimata per data`);
  }
  if (status.last_entry_date) {
    const today = new Date(options.today ?? new Date().toISOString().slice(0, 10));
    const days = Math.floor((today.getTime() - new Date(status.last_entry_date).getTime()) / 86_400_000);
    if (days > 90) add('avviso', 'diario-vecchio', `l'ultima voce del diario ha ${days} giorni`, 'JOURNAL.md');
  }

  // Invecchiamento: quanti commit hanno toccato i file citati da una sezione dopo l'ultima modifica del file di memoria.
  const threshold = options.stale ?? 10;
  for (const file of LIVING) {
    const loaded = files.get(file);
    if (!loaded) continue;
    const full = path.join(memory.dir, file);
    const since =
      memory.mode === 'public'
        ? git(['log', '-1', '--format=%H', '--', path.relative(root, full)], root)
        : null;
    const range = since ? [`${since}..HEAD`] : [`--since=${fs.statSync(full).mtime.toISOString()}`];
    for (const section of loaded.doc.sections) {
      if (section.kind !== 'id') continue;
      const refs = checkRefs(root, section.body.join('\n')).valid;
      if (!refs.length) continue;
      const out = git(['log', '--format=%h', ...range, '--', ...refs], root);
      const count = out ? out.split('\n').filter(Boolean).length : 0;
      if (count >= threshold) {
        add('avviso', 'invecchiata', `sezione "${section.attrs.id}": ${count} commit sui file che cita dall'ultimo aggiornamento`, file);
      }
    }
  }

  return { ok: !findings.some((f) => f.level === 'errore'), findings };
}

export function printCheck(report: CheckReport): void {
  if (!report.findings.length) {
    console.log(pc.green('✓ Memoria valida, nessuna segnalazione.'));
    return;
  }
  for (const f of report.findings) {
    const mark = f.level === 'errore' ? pc.red('✗ errore') : pc.yellow('! avviso');
    console.log(`${mark}  ${f.file ? pc.bold(f.file) + ': ' : ''}${f.message}`);
  }
  const errors = report.findings.filter((f) => f.level === 'errore').length;
  console.log(`\n${errors} errori, ${report.findings.length - errors} avvisi.`);
}
