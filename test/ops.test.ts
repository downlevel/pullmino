import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyOps } from '../src/memory/ops.js';
import { parseMemory, protection } from '../src/memory/sections.js';
import { TODAY, read, useSandbox, write } from './helpers.js';

describe('applicazione delle operazioni', () => {
  const box = useSandbox();
  const ctx = () => ({ memoryDir: path.join(box.dir, 'mem'), head: 'abc1234', today: TODAY });
  const mem = (file: string) => read(path.join(box.dir, 'mem'), file);
  const seed = () => {
    applyOps(ctx(), [
      { op: 'create', file: 'NEXT.md', content: '# Prossimi passi\n\n## Punto\n<!-- pm:id=punto -->\nInizio.\n\n## Da fare\n<!-- pm:id=da-fare -->\n- [ ] uno\n' },
      { op: 'create', file: 'JOURNAL.md', content: `# Diario\n\n## ${TODAY} · Avvio\n<!-- pm:entry source=sessione -->\n- primo\n` },
    ]);
  };

  it('create scrive il file con gli hash e registra HEAD nella voce del diario', () => {
    seed();
    expect(mem('NEXT.md')).toMatch(/<!-- pm:id=punto hash=[0-9a-f]{8} -->/);
    expect(mem('JOURNAL.md')).toMatch(/<!-- pm:entry head=abc1234 source=sessione hash=[0-9a-f]{8} -->/);
  });

  it('create rifiuta un file che esiste già', () => {
    seed();
    const r = applyOps(ctx(), [{ op: 'create', file: 'NEXT.md', content: '# x\n' }]);
    expect(r.rejected[0]?.reason).toContain('esiste già');
  });

  it('replace cambia solo la sezione indicata', () => {
    seed();
    const before = mem('NEXT.md');
    const r = applyOps(ctx(), [{ op: 'replace', file: 'NEXT.md', id: 'punto', content: 'A metà.' }]);
    expect(r.applied).toHaveLength(1);
    const after = mem('NEXT.md');
    expect(after).toContain('A metà.');
    expect(after).not.toContain('Inizio.');
    // la sezione non toccata resta identica, riga per riga
    expect(after.slice(after.indexOf('## Da fare'))).toBe(before.slice(before.indexOf('## Da fare')));
  });

  it('replace su un id inesistente viene scartata, le altre operazioni passano', () => {
    seed();
    const r = applyOps(ctx(), [
      { op: 'replace', file: 'NEXT.md', id: 'non-esiste', content: 'x' },
      { op: 'replace', file: 'NEXT.md', id: 'punto', content: 'Valida.' },
    ]);
    expect(r.rejected).toHaveLength(1);
    expect(r.rejected[0]?.index).toBe(0);
    expect(r.applied).toHaveLength(1);
    expect(mem('NEXT.md')).toContain('Valida.');
  });

  it('non sovrascrive una sezione modificata a mano, salvo conferma', () => {
    seed();
    write(path.join(box.dir, 'mem'), 'NEXT.md', mem('NEXT.md').replace('Inizio.', 'Scritto da me.'));
    const op = { op: 'replace', file: 'NEXT.md', id: 'punto', content: "Dell'AI." };
    const refused = applyOps(ctx(), [op]);
    expect(refused.rejected[0]?.reason).toContain('modificata a mano');
    expect(mem('NEXT.md')).toContain('Scritto da me.');
    const forced = applyOps(ctx(), [op], { force: ['punto'] });
    expect(forced.applied).toHaveLength(1);
    expect(mem('NEXT.md')).toContain("Dell'AI.");
  });

  it('non sovrascrive una sezione marcata manuale', () => {
    seed();
    applyOps(ctx(), [{ op: 'replace', file: 'NEXT.md', id: 'punto', content: '<!-- pullmino:manual -->\nMia.' }]);
    const r = applyOps(ctx(), [{ op: 'replace', file: 'NEXT.md', id: 'punto', content: 'x' }]);
    expect(r.rejected[0]?.reason).toContain('manuale');
  });

  it('add inserisce una sezione nuova e rifiuta gli id duplicati o malformati', () => {
    seed();
    const r = applyOps(ctx(), [
      { op: 'add', file: 'NEXT.md', id: 'idee', title: 'Idee', content: '- una', after: 'punto' },
      { op: 'add', file: 'NEXT.md', id: 'punto', title: 'Doppia', content: 'x' },
      { op: 'add', file: 'NEXT.md', id: 'Id Sbagliato', title: 'x', content: 'x' },
    ]);
    expect(r.applied).toHaveLength(1);
    expect(r.rejected).toHaveLength(2);
    const titles = parseMemory(mem('NEXT.md')).sections.map((s) => s.title);
    expect(titles).toEqual(['Punto', 'Idee', 'Da fare']);
  });

  it('delete richiede il permesso esplicito', () => {
    seed();
    const op = { op: 'delete', file: 'NEXT.md', id: 'da-fare' };
    expect(applyOps(ctx(), [op]).rejected).toHaveLength(1);
    expect(applyOps(ctx(), [op], { allowDelete: true }).applied).toHaveLength(1);
    expect(mem('NEXT.md')).not.toContain('Da fare');
  });

  it('journal-add mette la voce in cima con HEAD e data', () => {
    seed();
    applyOps({ ...ctx(), head: 'def5678', today: '2026-11-20' }, [{ op: 'journal-add', title: 'Seconda', content: '- fatto', source: 'sessione' }]);
    const entries = parseMemory(mem('JOURNAL.md')).sections;
    expect(entries[0]?.title).toBe('2026-11-20 · Seconda');
    expect(entries[0]?.attrs.head).toBe('def5678');
    expect(entries[1]?.title).toBe(`${TODAY} · Avvio`);
    expect(mem('JOURNAL.md').startsWith('# Diario\n')).toBe(true);
  });

  it('journal-update aggiorna solo la voce di oggi', () => {
    seed();
    const ok = applyOps({ ...ctx(), head: 'fff0000' }, [{ op: 'journal-update', append: '- secondo', title: 'Avvio e oltre' }]);
    expect(ok.applied).toHaveLength(1);
    const top = parseMemory(mem('JOURNAL.md')).sections[0]!;
    expect(top.title).toBe(`${TODAY} · Avvio e oltre`);
    expect(top.body.join('\n')).toBe('- primo\n- secondo');
    expect(top.attrs.head).toBe('fff0000');
    expect(protection(top)).toBeNull();
    const late = applyOps({ ...ctx(), today: '2026-12-01' }, [{ op: 'journal-update', append: '- terzo' }]);
    expect(late.rejected[0]?.reason).toContain('non di oggi');
  });

  it('oscura i segreti prima di scrivere', () => {
    seed();
    const r = applyOps(ctx(), [{ op: 'replace', file: 'NEXT.md', id: 'punto', content: 'La chiave è AKIAIOSFODNN7EXAMPLE.' }]);
    expect(r.redactions).toHaveLength(1);
    expect(mem('NEXT.md')).toContain('[REDACTED]');
    expect(mem('NEXT.md')).not.toContain('AKIA');
  });

  it('rifiuta operazioni sconosciute o su file fuori dalla memoria', () => {
    seed();
    const r = applyOps(ctx(), [{ op: 'rm-rf' }, { op: 'create', file: '../fuori.md', content: 'x' }, 'testo', null]);
    expect(r.rejected).toHaveLength(4);
    expect(r.applied).toHaveLength(0);
    expect(fs.existsSync(path.join(box.dir, 'fuori.md'))).toBe(false);
  });

  it('con dryRun non scrive nulla ma descrive i cambiamenti', () => {
    seed();
    const before = mem('NEXT.md');
    const r = applyOps(ctx(), [{ op: 'replace', file: 'NEXT.md', id: 'punto', content: 'Prova.' }], { dryRun: true });
    expect(r.changes[0]?.after).toContain('Prova.');
    expect(mem('NEXT.md')).toBe(before);
  });
});
