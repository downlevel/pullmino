import { describe, expect, it } from 'vitest';
import { bodyHash, parseMemory, protection, serializeMemory, stamp } from '../src/memory/sections.js';
import { stampMissing } from '../src/memory/ops.js';
import { redactSecrets } from '../src/safety/secrets.js';
import { refsIn } from '../src/memory/refs.js';
import { makeSkipper } from '../src/safety/ignore.js';

const SAMPLE = `# Titolo

Introduzione.

## Prima
<!-- pm:id=prima -->
Testo della prima.

\`\`\`
## questo non è un titolo
\`\`\`

## Seconda
<!-- pm:id=seconda source=utente date=2026-01-01 -->
Testo.

## 2026-11-14 · Voce
<!-- pm:entry head=abc1234 source=sessione -->
- punto

## Senza ancora
Scritta a mano.
`;

describe('sezioni della memoria', () => {
  it('rilegge e riscrive un file senza cambiarlo', () => {
    expect(serializeMemory(parseMemory(SAMPLE))).toBe(SAMPLE);
  });

  it('riconosce id, voci del diario e sezioni senza ancora; ignora i titoli nei blocchi di codice', () => {
    const doc = parseMemory(SAMPLE);
    expect(doc.sections.map((s) => s.kind)).toEqual(['id', 'id', 'entry', 'plain']);
    expect(doc.sections[1]?.attrs).toEqual({ id: 'seconda', source: 'utente', date: '2026-01-01' });
    expect(doc.sections[2]?.attrs.head).toBe('abc1234');
    expect(doc.sections[0]?.body.join('\n')).toContain('## questo non è un titolo');
  });

  it("l'hash non dipende da spazi finali e righe vuote ai bordi", () => {
    expect(bodyHash(['a', 'b'])).toBe(bodyHash(['', 'a  ', 'b', '', '']));
    expect(bodyHash(['a', 'b'])).not.toBe(bodyHash(['a', 'c']));
  });

  it('una sezione con hash modificata a mano risulta protetta', () => {
    const doc = parseMemory(SAMPLE);
    const s = doc.sections[0]!;
    expect(protection(s)).toBeNull(); // senza hash: non protetta
    stamp(s);
    expect(protection(s)).toBeNull();
    const edited = parseMemory(serializeMemory(doc).replace('Testo della prima.', 'Riscritto da me.'));
    expect(protection(edited.sections[0]!)).toBe('edited');
  });

  it('il marcatore manuale protegge sempre', () => {
    const doc = parseMemory('## A\n<!-- pm:id=a -->\n<!-- pullmino:manual -->\nmio\n');
    expect(protection(doc.sections[0]!)).toBe('manual');
  });

  it('stamp aggiunge gli hash mancanti e lascia intatto il resto', () => {
    const { text, stamped } = stampMissing(SAMPLE);
    expect(stamped).toBe(3);
    expect(text).toContain('Scritta a mano.');
    expect(text.replace(/ hash=[0-9a-f]{8}/g, '')).toBe(SAMPLE);
    expect(stampMissing(text).stamped).toBe(0);
  });
});

describe('filtro dei segreti', () => {
  it('oscura chiavi e valori, non i segnaposto', () => {
    const r = redactSecrets(
      'AWS AKIAIOSFODNN7EXAMPLE\nSECRET_KEY=abcdefghijklmnop1234\npassword: ${DB_PASSWORD}\ndb postgres://utente:pippo123@host/db\ntoken = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"',
    );
    expect(r.text).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(r.text).not.toContain('abcdefghijklmnop1234');
    expect(r.text).not.toContain('pippo123');
    expect(r.text).not.toContain('ghp_abcdef');
    expect(r.text).toContain('${DB_PASSWORD}');
    expect(r.found.length).toBeGreaterThanOrEqual(4);
  });

  it('non tocca il testo normale', () => {
    const text = 'La variabile `SECRET_KEY` deve avere almeno 32 caratteri. Token: vedi il file .env';
    expect(redactSecrets(text)).toEqual({ text, found: [] });
  });
});

describe('riferimenti e file da saltare', () => {
  it('estrae i percorsi citati tra backtick', () => {
    expect(refsIn('Vedi `src/a.ts:42`, `README.md`, `npm run dev`, `https://x.y/z`, `nome` e `a/b`.')).toEqual(['src/a.ts', 'README.md', 'a/b']);
  });

  it('salta lockfile e file di segreti, non .env.example', () => {
    const skip = makeSkipper(['generato/**']);
    expect(skip('package-lock.json')).toBe('ignorato');
    expect(skip('web/dist/app.js')).toBe('ignorato');
    expect(skip('generato/x.ts')).toBe('ignorato');
    expect(skip('.env')).toBe('segreto');
    expect(skip('config/.env.production')).toBe('segreto');
    expect(skip('.env.example')).toBeNull();
    expect(skip('src/a.ts')).toBeNull();
  });
});
