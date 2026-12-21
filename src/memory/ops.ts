import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { MEMORY_FILES, type MemoryFile } from '../core/project.js';
import { writeFileAtomic } from '../core/paths.js';
import { redactSecrets } from '../safety/secrets.js';
import {
  bodyHash,
  entryDate,
  findById,
  parseMemory,
  protection,
  serializeMemory,
  stamp,
  type MemoryDoc,
  type Section,
} from './sections.js';

export const SOURCES = ['sessione', 'utente', 'documento', 'ricostruito'] as const;
const file = z.enum(MEMORY_FILES);
const id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'id: solo minuscole, cifre e trattini');
const source = z.enum(SOURCES);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'data nel formato AAAA-MM-GG');

/** Le operazioni che una skill può chiedere. Tutto il resto viene rifiutato. */
export const opSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('create'), file, content: z.string().min(1) }),
  z.object({ op: z.literal('replace'), file, id, content: z.string(), title: z.string().optional(), source: source.optional(), date: date.optional() }),
  z.object({ op: z.literal('add'), file, id, title: z.string().min(1), content: z.string(), source: source.optional(), date: date.optional(), after: id.optional() }),
  z.object({ op: z.literal('delete'), file, id }),
  z.object({ op: z.literal('journal-add'), title: z.string().min(1), content: z.string().min(1), source, date: date.optional() }),
  z.object({ op: z.literal('journal-compact'), month: z.string().regex(/^\d{4}-\d{2}$/, 'mese nel formato AAAA-MM'), content: z.string().min(1), title: z.string().optional() }),
  z.object({ op: z.literal('journal-update'), content: z.string().optional(), append: z.string().optional(), title: z.string().optional() }),
]);
export type Op = z.infer<typeof opSchema>;

/** Dalla meno alla più affidabile: una voce che ne riassume altre prende la meno affidabile. */
const RELIABILITY: readonly string[] = ['ricostruito', 'documento', 'utente', 'sessione'];
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
/** Giorni oltre i quali le voci del diario si possono riassumere per mese. */
export const COMPACT_AFTER_DAYS = 60;

export interface ApplyContext {
  memoryDir: string;
  /** Hash corto di HEAD adesso: finisce nelle voci del diario. */
  head: string | null;
  today: string;
}

export interface ApplyOptions {
  /** Sezioni protette che l'utente ha accettato di sovrascrivere: "FILE.md#id", "id" oppure "journal". */
  force?: string[];
  allowDelete?: boolean;
  dryRun?: boolean;
}

export interface ApplyResult {
  applied: { index: number; op: string; file: string; id?: string }[];
  rejected: { index: number; op: string; reason: string }[];
  redactions: { index: number; found: string[] }[];
  changes: { file: MemoryFile; before: string | null; after: string }[];
}

class Reject extends Error {}

const lines = (text: string) => text.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');

export function applyOps(ctx: ApplyContext, rawOps: unknown[], options: ApplyOptions = {}): ApplyResult {
  const force = new Set(options.force ?? []);
  const result: ApplyResult = { applied: [], rejected: [], redactions: [], changes: [] };
  const original = new Map<MemoryFile, string | null>();
  const docs = new Map<MemoryFile, MemoryDoc>();

  const read = (name: MemoryFile): string | null => {
    if (!original.has(name)) {
      const full = path.join(ctx.memoryDir, name);
      original.set(name, fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null);
    }
    return original.get(name) ?? null;
  };
  const doc = (name: MemoryFile): MemoryDoc => {
    let d = docs.get(name);
    if (!d) {
      const text = read(name);
      if (text === null) throw new Reject(`${name} non esiste: va creato prima con l'operazione "create"`);
      d = parseMemory(text);
      docs.set(name, d);
    }
    return d;
  };
  const guard = (section: Section, key: string, name: string) => {
    const why = protection(section);
    if (!why || force.has(key) || force.has(`${name}#${key}`)) return;
    throw new Reject(
      why === 'manual'
        ? `la sezione "${key}" di ${name} è marcata come manuale: serve la conferma dell'utente`
        : `la sezione "${key}" di ${name} è stata modificata a mano: serve la conferma dell'utente`,
    );
  };
  const clean = (index: number, text: string): string => {
    const r = redactSecrets(text);
    if (r.found.length) result.redactions.push({ index, found: r.found });
    return r.text;
  };

  rawOps.forEach((raw, index) => {
    const opName = typeof raw === 'object' && raw && 'op' in raw ? String((raw as { op: unknown }).op) : '?';
    try {
      const parsed = opSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Reject(parsed.error.issues.map((i) => `${i.path.join('.') || 'operazione'}: ${i.message}`).join('; '));
      }
      const op = parsed.data;
      switch (op.op) {
        case 'create': {
          if (read(op.file) !== null || docs.has(op.file)) throw new Reject(`${op.file} esiste già: usa "replace" o "add"`);
          const d = parseMemory(clean(index, op.content));
          const ids = new Set<string>();
          for (const s of d.sections) {
            if (s.kind === 'id') {
              if (ids.has(s.attrs.id ?? '')) throw new Reject(`id duplicato in ${op.file}: ${s.attrs.id}`);
              ids.add(s.attrs.id ?? '');
            }
            stamp(s);
          }
          if (op.file === 'JOURNAL.md') {
            const top = d.sections.find((s) => s.kind === 'entry');
            if (top && (!top.attrs.head || top.attrs.head === 'auto')) top.attrs.head = ctx.head ?? 'none';
          }
          docs.set(op.file, d);
          result.applied.push({ index, op: op.op, file: op.file });
          break;
        }
        case 'replace': {
          const section = findById(doc(op.file), op.id);
          if (!section) throw new Reject(`in ${op.file} non c'è una sezione con id "${op.id}"`);
          guard(section, op.id, op.file);
          section.body = lines(clean(index, op.content));
          if (op.title) section.title = op.title;
          if (op.source) section.attrs.source = op.source;
          if (op.date) section.attrs.date = op.date;
          stamp(section);
          result.applied.push({ index, op: op.op, file: op.file, id: op.id });
          break;
        }
        case 'add': {
          const d = doc(op.file);
          if (findById(d, op.id)) throw new Reject(`in ${op.file} esiste già una sezione con id "${op.id}"`);
          const section: Section = {
            title: op.title,
            kind: 'id',
            attrs: { id: op.id, ...(op.source ? { source: op.source } : {}), ...(op.date ? { date: op.date } : {}) },
            body: lines(clean(index, op.content)),
            raw: null,
          };
          stamp(section);
          let at = d.sections.length;
          if (op.after) {
            const i = d.sections.findIndex((s) => s.kind === 'id' && s.attrs.id === op.after);
            if (i < 0) throw new Reject(`in ${op.file} non c'è una sezione con id "${op.after}" dopo cui inserire`);
            at = i + 1;
          }
          d.sections.splice(at, 0, section);
          result.applied.push({ index, op: op.op, file: op.file, id: op.id });
          break;
        }
        case 'delete': {
          if (!options.allowDelete) throw new Reject('le eliminazioni richiedono la conferma dell\'utente (--allow-delete)');
          const d = doc(op.file);
          const section = findById(d, op.id);
          if (!section) throw new Reject(`in ${op.file} non c'è una sezione con id "${op.id}"`);
          guard(section, op.id, op.file);
          d.sections.splice(d.sections.indexOf(section), 1);
          result.applied.push({ index, op: op.op, file: op.file, id: op.id });
          break;
        }
        case 'journal-add': {
          const d = doc('JOURNAL.md');
          const section: Section = {
            title: `${op.date ?? ctx.today} · ${op.title}`,
            kind: 'entry',
            attrs: { head: ctx.head ?? 'none', source: op.source },
            body: lines(clean(index, op.content)),
            raw: null,
          };
          stamp(section);
          const first = d.sections.findIndex((s) => s.kind === 'entry');
          d.sections.splice(first < 0 ? d.sections.length : first, 0, section);
          result.applied.push({ index, op: op.op, file: 'JOURNAL.md' });
          break;
        }
        case 'journal-compact': {
          const d = doc('JOURNAL.md');
          const entries = d.sections.filter((x) => x.kind === 'entry' && entryDate(x)?.startsWith(op.month));
          if (entries.length < 2) throw new Reject(`il diario ha ${entries.length} voci di ${op.month}: non c'è niente da compattare`);
          const dates = entries.map((x) => entryDate(x) ?? '').sort();
          const newest = dates.at(-1) ?? '';
          const cutoff = new Date(new Date(ctx.today).getTime() - COMPACT_AFTER_DAYS * 86_400_000).toISOString().slice(0, 10);
          if (newest >= cutoff && !force.has('journal')) {
            throw new Reject(`${op.month} ha voci più recenti di ${COMPACT_AFTER_DAYS} giorni: si compattano solo i mesi più vecchi`);
          }
          for (const entry of entries) guard(entry, 'journal', 'JOURNAL.md');
          // Il diario va dalla voce più recente alla più vecchia: la prima del mese è l'ultima in ordine di tempo.
          const latest = entries[0] as Section;
          const source = RELIABILITY.find((r) => entries.some((x) => (x.attrs.source ?? 'ricostruito') === r)) ?? 'ricostruito';
          const [year = '', month = '01'] = op.month.split('-');
          const section: Section = {
            title: `${newest} · ${op.title ?? `Riassunto di ${MONTHS[Number(month) - 1]} ${year}`}`,
            kind: 'entry',
            attrs: { head: latest.attrs.head ?? 'none', source, compacted: String(entries.length) },
            body: lines(clean(index, op.content)),
            raw: null,
          };
          stamp(section);
          const at = d.sections.indexOf(latest);
          d.sections = d.sections.filter((x) => !entries.includes(x));
          d.sections.splice(at, 0, section);
          result.applied.push({ index, op: op.op, file: 'JOURNAL.md' });
          break;
        }
        case 'journal-update': {
          if (op.content === undefined && op.append === undefined && !op.title) {
            throw new Reject('journal-update richiede almeno uno tra content, append e title');
          }
          const section = doc('JOURNAL.md').sections.find((s) => s.kind === 'entry');
          if (!section) throw new Reject('il diario non ha ancora voci: usa "journal-add"');
          // Si aggiorna solo la voce della sessione in corso: una voce di un altro giorno non si tocca.
          if (entryDate(section) !== ctx.today && !force.has('journal')) {
            throw new Reject(`la voce più recente del diario è del ${entryDate(section) ?? '?'}, non di oggi: usa "journal-add"`);
          }
          guard(section, 'journal', 'JOURNAL.md');
          if (op.content !== undefined) section.body = lines(clean(index, op.content));
          if (op.append !== undefined) {
            const body = [...section.body];
            while (body.length && body.at(-1)?.trim() === '') body.pop();
            section.body = [...body, ...lines(clean(index, op.append))];
          }
          if (op.title) section.title = `${entryDate(section) ?? ctx.today} · ${op.title}`;
          section.attrs.head = ctx.head ?? 'none';
          stamp(section);
          result.applied.push({ index, op: op.op, file: 'JOURNAL.md' });
          break;
        }
      }
    } catch (e) {
      if (!(e instanceof Reject)) throw e;
      result.rejected.push({ index, op: opName, reason: e.message });
    }
  });

  for (const [name, d] of docs) {
    const before = original.get(name) ?? null;
    const after = serializeMemory(d);
    if (after !== before) result.changes.push({ file: name, before, after });
  }

  if (!options.dryRun && result.changes.length) writeAll(ctx.memoryDir, result.changes);
  return result;
}

/** Scrive tutti i file oppure nessuno: se una scrittura fallisce, ripristina quelli già scritti. */
function writeAll(memoryDir: string, changes: ApplyResult['changes']): void {
  const done: ApplyResult['changes'] = [];
  try {
    for (const change of changes) {
      writeFileAtomic(path.join(memoryDir, change.file), change.after);
      done.push(change);
    }
  } catch (e) {
    for (const change of done) {
      const full = path.join(memoryDir, change.file);
      if (change.before === null) fs.rmSync(full, { force: true });
      else fs.writeFileSync(full, change.before);
    }
    throw e;
  }
}

/** Aggiunge l'hash alle sezioni che non ce l'hanno (memorie create prima di M1). */
export function stampMissing(text: string): { text: string; stamped: number } {
  const d = parseMemory(text);
  let stamped = 0;
  for (const s of d.sections) {
    if (s.kind !== 'plain' && !s.attrs.hash) {
      s.attrs.hash = bodyHash(s.body);
      s.raw = null;
      stamped++;
    }
  }
  return { text: stamped ? serializeMemory(d) : text, stamped };
}
