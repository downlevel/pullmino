import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyOps } from '../src/memory/ops.js';
import { parseMemory, protection } from '../src/memory/sections.js';
import { TODAY, read, useSandbox, write } from './helpers.js';

describe('applying operations', () => {
  const box = useSandbox();
  const ctx = () => ({ memoryDir: path.join(box.dir, 'mem'), head: 'abc1234', today: TODAY });
  const mem = (file: string) => read(path.join(box.dir, 'mem'), file);
  const seed = () => {
    applyOps(ctx(), [
      { op: 'create', file: 'NEXT.md', content: '# Next steps\n\n## Where I left off\n<!-- pm:id=punto -->\nStart.\n\n## To do\n<!-- pm:id=da-fare -->\n- [ ] one\n' },
      { op: 'create', file: 'JOURNAL.md', content: `# Journal\n\n## ${TODAY} · Kick-off\n<!-- pm:entry source=sessione -->\n- first\n` },
    ]);
  };

  it('create writes the file with the hashes and records HEAD in the journal entry', () => {
    seed();
    expect(mem('NEXT.md')).toMatch(/<!-- pm:id=punto hash=[0-9a-f]{8} -->/);
    expect(mem('JOURNAL.md')).toMatch(/<!-- pm:entry head=abc1234 source=sessione hash=[0-9a-f]{8} -->/);
  });

  it('create rejects a file that already exists', () => {
    seed();
    const r = applyOps(ctx(), [{ op: 'create', file: 'NEXT.md', content: '# x\n' }]);
    expect(r.rejected[0]?.reason).toContain('already exists');
  });

  it('replace changes only the given section', () => {
    seed();
    const before = mem('NEXT.md');
    const r = applyOps(ctx(), [{ op: 'replace', file: 'NEXT.md', id: 'punto', content: 'Halfway.' }]);
    expect(r.applied).toHaveLength(1);
    const after = mem('NEXT.md');
    expect(after).toContain('Halfway.');
    expect(after).not.toContain('Start.');
    // the untouched section stays identical, line by line
    expect(after.slice(after.indexOf('## To do'))).toBe(before.slice(before.indexOf('## To do')));
  });

  it('replace on a missing id is rejected, the other operations go through', () => {
    seed();
    const r = applyOps(ctx(), [
      { op: 'replace', file: 'NEXT.md', id: 'does-not-exist', content: 'x' },
      { op: 'replace', file: 'NEXT.md', id: 'punto', content: 'Valid.' },
    ]);
    expect(r.rejected).toHaveLength(1);
    expect(r.rejected[0]?.index).toBe(0);
    expect(r.applied).toHaveLength(1);
    expect(mem('NEXT.md')).toContain('Valid.');
  });

  it('does not overwrite a section edited by hand, unless confirmed', () => {
    seed();
    write(path.join(box.dir, 'mem'), 'NEXT.md', mem('NEXT.md').replace('Start.', 'Written by me.'));
    const op = { op: 'replace', file: 'NEXT.md', id: 'punto', content: 'From the AI.' };
    const refused = applyOps(ctx(), [op]);
    expect(refused.rejected[0]?.reason).toContain('edited by hand');
    expect(mem('NEXT.md')).toContain('Written by me.');
    const forced = applyOps(ctx(), [op], { force: ['punto'] });
    expect(forced.applied).toHaveLength(1);
    expect(mem('NEXT.md')).toContain('From the AI.');
  });

  it('does not overwrite a section marked manual', () => {
    seed();
    applyOps(ctx(), [{ op: 'replace', file: 'NEXT.md', id: 'punto', content: '<!-- pullmino:manual -->\nMine.' }]);
    const r = applyOps(ctx(), [{ op: 'replace', file: 'NEXT.md', id: 'punto', content: 'x' }]);
    expect(r.rejected[0]?.reason).toContain('marked as manual');
  });

  it('add inserts a new section and rejects duplicate or malformed ids', () => {
    seed();
    const r = applyOps(ctx(), [
      { op: 'add', file: 'NEXT.md', id: 'idee', title: 'Ideas', content: '- one', after: 'punto' },
      { op: 'add', file: 'NEXT.md', id: 'punto', title: 'Duplicate', content: 'x' },
      { op: 'add', file: 'NEXT.md', id: 'Wrong Id', title: 'x', content: 'x' },
    ]);
    expect(r.applied).toHaveLength(1);
    expect(r.rejected).toHaveLength(2);
    const titles = parseMemory(mem('NEXT.md')).sections.map((s) => s.title);
    expect(titles).toEqual(['Where I left off', 'Ideas', 'To do']);
  });

  it('delete needs explicit permission', () => {
    seed();
    const op = { op: 'delete', file: 'NEXT.md', id: 'da-fare' };
    expect(applyOps(ctx(), [op]).rejected).toHaveLength(1);
    expect(applyOps(ctx(), [op], { allowDelete: true }).applied).toHaveLength(1);
    expect(mem('NEXT.md')).not.toContain('To do');
  });

  it('journal-add puts the entry at the top with HEAD and date', () => {
    seed();
    applyOps({ ...ctx(), head: 'def5678', today: '2026-11-20' }, [{ op: 'journal-add', title: 'Second', content: '- done', source: 'sessione' }]);
    const entries = parseMemory(mem('JOURNAL.md')).sections;
    expect(entries[0]?.title).toBe('2026-11-20 · Second');
    expect(entries[0]?.attrs.head).toBe('def5678');
    expect(entries[1]?.title).toBe(`${TODAY} · Kick-off`);
    expect(mem('JOURNAL.md').startsWith('# Journal\n')).toBe(true);
  });

  it("journal-update updates only today's entry", () => {
    seed();
    const ok = applyOps({ ...ctx(), head: 'fff0000' }, [{ op: 'journal-update', append: '- second', title: 'Kick-off and beyond' }]);
    expect(ok.applied).toHaveLength(1);
    const top = parseMemory(mem('JOURNAL.md')).sections[0]!;
    expect(top.title).toBe(`${TODAY} · Kick-off and beyond`);
    expect(top.body.join('\n')).toBe('- first\n- second');
    expect(top.attrs.head).toBe('fff0000');
    expect(protection(top)).toBeNull();
    const late = applyOps({ ...ctx(), today: '2026-12-01' }, [{ op: 'journal-update', append: '- third' }]);
    expect(late.rejected[0]?.reason).toContain('not today');
  });

  it('redacts secrets before writing', () => {
    seed();
    const r = applyOps(ctx(), [{ op: 'replace', file: 'NEXT.md', id: 'punto', content: 'The key is AKIAIOSFODNN7EXAMPLE.' }]);
    expect(r.redactions).toHaveLength(1);
    expect(mem('NEXT.md')).toContain('[REDACTED]');
    expect(mem('NEXT.md')).not.toContain('AKIA');
  });

  it('rejects unknown operations or operations on files outside the memory', () => {
    seed();
    const r = applyOps(ctx(), [{ op: 'rm-rf' }, { op: 'create', file: '../outside.md', content: 'x' }, 'text', null]);
    expect(r.rejected).toHaveLength(4);
    expect(r.applied).toHaveLength(0);
    expect(fs.existsSync(path.join(box.dir, 'outside.md'))).toBe(false);
  });

  it('with dryRun writes nothing but describes the changes', () => {
    seed();
    const before = mem('NEXT.md');
    const r = applyOps(ctx(), [{ op: 'replace', file: 'NEXT.md', id: 'punto', content: 'Trial.' }], { dryRun: true });
    expect(r.changes[0]?.after).toContain('Trial.');
    expect(mem('NEXT.md')).toBe(before);
  });
});
