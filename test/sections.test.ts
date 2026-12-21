import { describe, expect, it } from 'vitest';
import { bodyHash, parseMemory, protection, serializeMemory, stamp } from '../src/memory/sections.js';
import { stampMissing } from '../src/memory/ops.js';
import { redactSecrets } from '../src/safety/secrets.js';
import { refsIn } from '../src/memory/refs.js';
import { makeSkipper } from '../src/safety/ignore.js';

const SAMPLE = `# Title

Introduction.

## First
<!-- pm:id=first -->
Text of the first.

\`\`\`
## this is not a heading
\`\`\`

## Second
<!-- pm:id=second source=utente date=2026-01-01 -->
Text.

## 2026-11-14 · Entry
<!-- pm:entry head=abc1234 source=sessione -->
- point

## No anchor
Written by hand.
`;

describe('memory sections', () => {
  it('reads and writes a file back without changing it', () => {
    expect(serializeMemory(parseMemory(SAMPLE))).toBe(SAMPLE);
  });

  it('recognizes ids, journal entries and sections without an anchor; ignores headings in code blocks', () => {
    const doc = parseMemory(SAMPLE);
    expect(doc.sections.map((s) => s.kind)).toEqual(['id', 'id', 'entry', 'plain']);
    expect(doc.sections[1]?.attrs).toEqual({ id: 'second', source: 'utente', date: '2026-01-01' });
    expect(doc.sections[2]?.attrs.head).toBe('abc1234');
    expect(doc.sections[0]?.body.join('\n')).toContain('## this is not a heading');
  });

  it('the hash does not depend on trailing spaces and blank lines at the edges', () => {
    expect(bodyHash(['a', 'b'])).toBe(bodyHash(['', 'a  ', 'b', '', '']));
    expect(bodyHash(['a', 'b'])).not.toBe(bodyHash(['a', 'c']));
  });

  it('a section with a hash edited by hand is protected', () => {
    const doc = parseMemory(SAMPLE);
    const s = doc.sections[0]!;
    expect(protection(s)).toBeNull(); // no hash: not protected
    stamp(s);
    expect(protection(s)).toBeNull();
    const edited = parseMemory(serializeMemory(doc).replace('Text of the first.', 'Rewritten by me.'));
    expect(protection(edited.sections[0]!)).toBe('edited');
  });

  it('the manual marker always protects', () => {
    const doc = parseMemory('## A\n<!-- pm:id=a -->\n<!-- pullmino:manual -->\nmine\n');
    expect(protection(doc.sections[0]!)).toBe('manual');
  });

  it('stamp adds the missing hashes and leaves the rest untouched', () => {
    const { text, stamped } = stampMissing(SAMPLE);
    expect(stamped).toBe(3);
    expect(text).toContain('Written by hand.');
    expect(text.replace(/ hash=[0-9a-f]{8}/g, '')).toBe(SAMPLE);
    expect(stampMissing(text).stamped).toBe(0);
  });
});

describe('secret filter', () => {
  it('redacts keys and values, not placeholders', () => {
    const r = redactSecrets(
      'AWS AKIAIOSFODNN7EXAMPLE\nSECRET_KEY=abcdefghijklmnop1234\npassword: ${DB_PASSWORD}\ndb postgres://user:pippo123@host/db\ntoken = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"',
    );
    expect(r.text).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(r.text).not.toContain('abcdefghijklmnop1234');
    expect(r.text).not.toContain('pippo123');
    expect(r.text).not.toContain('ghp_abcdef');
    expect(r.text).toContain('${DB_PASSWORD}');
    expect(r.found.length).toBeGreaterThanOrEqual(4);
  });

  it('leaves ordinary text alone', () => {
    const text = 'The `SECRET_KEY` variable must be at least 32 characters long. Token: see the .env file';
    expect(redactSecrets(text)).toEqual({ text, found: [] });
  });
});

describe('references and files to skip', () => {
  it('extracts the paths referenced in backticks', () => {
    expect(refsIn('See `src/a.ts:42`, `README.md`, `npm run dev`, `https://x.y/z`, `name` and `a/b`.')).toEqual(['src/a.ts', 'README.md', 'a/b']);
  });

  it('skips lockfiles and secret files, not .env.example', () => {
    const skip = makeSkipper(['generated/**']);
    expect(skip('package-lock.json')).toBe('ignored');
    expect(skip('web/dist/app.js')).toBe('ignored');
    expect(skip('generated/x.ts')).toBe('ignored');
    expect(skip('.env')).toBe('secret');
    expect(skip('config/.env.production')).toBe('secret');
    expect(skip('.env.example')).toBeNull();
    expect(skip('src/a.ts')).toBeNull();
  });
});
