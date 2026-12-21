import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { MEMORY_FILES, type MemoryFile } from '../core/project.js';
import { writeFileAtomic } from '../core/paths.js';
import { redactSecrets } from '../safety/secrets.js';
import { memoryText } from './lang.js';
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

/** Provenance values. They are identifiers written in the memory: they stay in Italian whatever its language. */
export const SOURCES = ['sessione', 'utente', 'documento', 'ricostruito'] as const;
const file = z.enum(MEMORY_FILES);
const id = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'id: lowercase letters, digits and hyphens only');
const source = z.enum(SOURCES);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date in the YYYY-MM-DD format');

/** The operations a skill can ask for. Anything else is rejected. */
export const opSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('create'), file, content: z.string().min(1) }),
  z.object({ op: z.literal('replace'), file, id, content: z.string(), title: z.string().optional(), source: source.optional(), date: date.optional() }),
  z.object({ op: z.literal('add'), file, id, title: z.string().min(1), content: z.string(), source: source.optional(), date: date.optional(), after: id.optional() }),
  z.object({ op: z.literal('delete'), file, id }),
  z.object({ op: z.literal('journal-add'), title: z.string().min(1), content: z.string().min(1), source, date: date.optional() }),
  z.object({ op: z.literal('journal-compact'), month: z.string().regex(/^\d{4}-\d{2}$/, 'month in the YYYY-MM format'), content: z.string().min(1), title: z.string().optional() }),
  z.object({ op: z.literal('journal-update'), content: z.string().optional(), append: z.string().optional(), title: z.string().optional() }),
]);
export type Op = z.infer<typeof opSchema>;

/** From least to most reliable: an entry that sums up others takes the least reliable one. */
const RELIABILITY: readonly string[] = ['ricostruito', 'documento', 'utente', 'sessione'];
/** Days after which journal entries can be summed up by month. */
export const COMPACT_AFTER_DAYS = 60;

export interface ApplyContext {
  memoryDir: string;
  /** Short hash of HEAD now: it goes into the journal entries. */
  head: string | null;
  today: string;
  /** The memory's language, for the text PullMino writes on its own (the title of a compacted entry). */
  language?: string;
}

export interface ApplyOptions {
  /** Protected sections the user agreed to overwrite: "FILE.md#id", "id" or "journal". */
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
      if (text === null) throw new Reject(`${name} does not exist: create it first with the "create" operation`);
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
        ? `section "${key}" of ${name} is marked as manual: it needs the user's confirmation`
        : `section "${key}" of ${name} was edited by hand: it needs the user's confirmation`,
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
        throw new Reject(parsed.error.issues.map((i) => `${i.path.join('.') || 'operation'}: ${i.message}`).join('; '));
      }
      const op = parsed.data;
      switch (op.op) {
        case 'create': {
          if (read(op.file) !== null || docs.has(op.file)) throw new Reject(`${op.file} already exists: use "replace" or "add"`);
          const d = parseMemory(clean(index, op.content));
          const ids = new Set<string>();
          for (const s of d.sections) {
            if (s.kind === 'id') {
              if (ids.has(s.attrs.id ?? '')) throw new Reject(`duplicate id in ${op.file}: ${s.attrs.id}`);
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
          if (!section) throw new Reject(`${op.file} has no section with id "${op.id}"`);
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
          if (findById(d, op.id)) throw new Reject(`${op.file} already has a section with id "${op.id}"`);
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
            if (i < 0) throw new Reject(`${op.file} has no section with id "${op.after}" to insert after`);
            at = i + 1;
          }
          d.sections.splice(at, 0, section);
          result.applied.push({ index, op: op.op, file: op.file, id: op.id });
          break;
        }
        case 'delete': {
          if (!options.allowDelete) throw new Reject("deletions need the user's confirmation (--allow-delete)");
          const d = doc(op.file);
          const section = findById(d, op.id);
          if (!section) throw new Reject(`${op.file} has no section with id "${op.id}"`);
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
          if (entries.length < 2) throw new Reject(`the journal has ${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} from ${op.month}: nothing to compact`);
          const dates = entries.map((x) => entryDate(x) ?? '').sort();
          const newest = dates.at(-1) ?? '';
          const cutoff = new Date(new Date(ctx.today).getTime() - COMPACT_AFTER_DAYS * 86_400_000).toISOString().slice(0, 10);
          if (newest >= cutoff && !force.has('journal')) {
            throw new Reject(`${op.month} has entries newer than ${COMPACT_AFTER_DAYS} days: only older months are compacted`);
          }
          for (const entry of entries) guard(entry, 'journal', 'JOURNAL.md');
          // The journal goes from the newest entry to the oldest: the month's first entry is the latest in time.
          const latest = entries[0] as Section;
          const source = RELIABILITY.find((r) => entries.some((x) => (x.attrs.source ?? 'ricostruito') === r)) ?? 'ricostruito';
          const [year = '', month = '01'] = op.month.split('-');
          const section: Section = {
            title: `${newest} · ${op.title ?? memoryText(ctx.language).compactTitle(Number(month), year)}`,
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
            throw new Reject('journal-update needs at least one of content, append and title');
          }
          const section = doc('JOURNAL.md').sections.find((s) => s.kind === 'entry');
          if (!section) throw new Reject('the journal has no entries yet: use "journal-add"');
          // Only the current session's entry is updated: an entry from another day is not touched.
          if (entryDate(section) !== ctx.today && !force.has('journal')) {
            throw new Reject(`the newest journal entry is from ${entryDate(section) ?? '?'}, not today: use "journal-add"`);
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

/** Writes all the files or none: if a write fails, it restores those already written. */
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

/** Adds the hash to the sections that have none (memories created before M1). */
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
