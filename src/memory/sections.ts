import crypto from 'node:crypto';

/**
 * A memory file is a preamble (title and introductory lines) followed by `## …` sections.
 * Under the title of every managed section there is an anchor:
 *   <!-- pm:id=auth hash=3fa9c1d2 -->                    section with a stable id
 *   <!-- pm:entry head=a1b2c3d source=sessione hash=… --> journal entry
 * The hash is the one of the content PullMino wrote: if it no longer matches,
 * the section was edited by hand.
 */
export interface Section {
  title: string;
  kind: 'id' | 'entry' | 'plain';
  attrs: Record<string, string>;
  /** Lines after the anchor (or after the title, if the section has no anchor). */
  body: string[];
  /** Original lines, until the section is changed: this way the rest of the file does not change. */
  raw: string[] | null;
}

export interface MemoryDoc {
  preamble: string[];
  sections: Section[];
}

export const MANUAL_MARKER = '<!-- pullmino:manual -->';
const HEADING = /^## (?!#)(.*)$/;
const ANCHOR = /^<!--\s*pm:(.+?)\s*-->\s*$/;
const FENCE = /^\s*(```|~~~)/;

function parseAnchor(line: string): Pick<Section, 'kind' | 'attrs'> | null {
  const m = line.match(ANCHOR);
  if (!m?.[1]) return null;
  const tokens = m[1].trim().split(/\s+/);
  const attrs: Record<string, string> = {};
  let kind: Section['kind'] | null = null;
  for (const token of tokens) {
    if (token === 'entry') {
      kind = 'entry';
      continue;
    }
    const eq = token.indexOf('=');
    if (eq < 1) continue;
    attrs[token.slice(0, eq)] = token.slice(eq + 1);
  }
  if (!kind) kind = attrs.id ? 'id' : null;
  return kind ? { kind, attrs } : null;
}

function buildSection(lines: string[]): Section {
  const title = (lines[0] ?? '').replace(HEADING, '$1').trim();
  let i = 1;
  while (i < lines.length && lines[i]?.trim() === '') i++;
  const anchor = i < lines.length ? parseAnchor(lines[i] ?? '') : null;
  if (!anchor) return { title, kind: 'plain', attrs: {}, body: lines.slice(1), raw: lines };
  return { title, kind: anchor.kind, attrs: anchor.attrs, body: lines.slice(i + 1), raw: lines };
}

export function parseMemory(text: string): MemoryDoc {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  const preamble: string[] = [];
  const sections: Section[] = [];
  let current: string[] | null = null;
  let inFence = false;
  for (const line of lines) {
    if (FENCE.test(line)) inFence = !inFence;
    if (!inFence && HEADING.test(line)) {
      if (current) sections.push(buildSection(current));
      current = [line];
    } else if (current) current.push(line);
    else preamble.push(line);
  }
  if (current) sections.push(buildSection(current));
  return { preamble, sections };
}

function trimBlank(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start]?.trim() === '') start++;
  while (end > start && lines[end - 1]?.trim() === '') end--;
  return lines.slice(start, end);
}

/** Hash of a section's content, insensitive to trailing spaces and blank lines at the edges. */
export function bodyHash(body: string[]): string {
  const normalized = trimBlank(body.map((l) => l.replace(/\s+$/, ''))).join('\n');
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 8);
}

const ATTR_ORDER: Record<Section['kind'], string[]> = {
  id: ['id', 'hash', 'source', 'date'],
  entry: ['head', 'source', 'hash'],
  plain: [],
};

export function anchorLine(section: Section): string {
  const order = ATTR_ORDER[section.kind];
  const keys = [...order.filter((k) => k in section.attrs), ...Object.keys(section.attrs).filter((k) => !order.includes(k))];
  const pairs = keys.map((k) => `${k}=${section.attrs[k]}`).join(' ');
  return section.kind === 'entry' ? `<!-- pm:entry ${pairs} -->` : `<!-- pm:${pairs} -->`;
}

function sectionLines(section: Section): string[] {
  if (section.raw) return section.raw;
  const lines = [`## ${section.title}`];
  if (section.kind !== 'plain') lines.push(anchorLine(section));
  return [...lines, ...trimBlank(section.body)];
}

export function serializeMemory(doc: MemoryDoc): string {
  const out = [...doc.preamble];
  for (const section of doc.sections) {
    if (out.length && out.at(-1)?.trim() !== '') out.push('');
    out.push(...sectionLines(section));
  }
  while (out.length && out.at(-1)?.trim() === '') out.pop();
  return out.join('\n') + '\n';
}

export const hasManualMarker = (section: Section) => section.body.some((l) => l.includes(MANUAL_MARKER));

/**
 * Why a section must not be overwritten without asking:
 * - 'manual': it carries the explicit marker;
 * - 'edited': its content no longer matches the hash PullMino wrote.
 * A section without a hash (memory created before M1) is not protected.
 */
export function protection(section: Section): 'manual' | 'edited' | null {
  if (hasManualMarker(section)) return 'manual';
  if (section.attrs.hash && section.attrs.hash !== bodyHash(section.body)) return 'edited';
  return null;
}

/** Marks the current content as written by PullMino. */
export function stamp(section: Section): void {
  if (section.kind === 'plain') return;
  section.attrs.hash = bodyHash(section.body);
  section.raw = null;
}

export const findById = (doc: MemoryDoc, id: string) =>
  doc.sections.find((s) => s.kind === 'id' && s.attrs.id === id) ?? null;

export const entryDate = (section: Section) => section.title.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
