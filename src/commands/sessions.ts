import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PullminoError } from '../core/errors.js';

/**
 * Trascrizioni delle sessioni Claude Code di un progetto.
 * Percorso e formato non sono un'interfaccia documentata: possono cambiare con un aggiornamento.
 */
export interface SessionFile {
  file: string;
  date: string;
  kb: number;
}

export function sessionsDir(root: string): string {
  const base = process.env.PULLMINO_CLAUDE_PROJECTS ?? path.join(os.homedir(), '.claude', 'projects');
  return path.join(base, root.replace(/[^a-zA-Z0-9]/g, '-'));
}

export function listSessions(root: string): SessionFile[] {
  const dir = sessionsDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.jsonl'))
    .map((f) => {
      const stat = fs.statSync(path.join(dir, f));
      return { file: path.join(dir, f), date: stat.mtime.toISOString().slice(0, 10), kb: Math.round(stat.size / 1024), t: stat.mtimeMs };
    })
    .sort((a, b) => a.t - b.t)
    .map(({ file, date, kb }) => ({ file, date, kb }));
}

/** Solo i messaggi scritti dall'utente, troncati: servono a capire le intenzioni. */
export function sessionUserMessages(file: string, maxChars = 20000): string[] {
  if (!fs.existsSync(file)) throw new PullminoError(`trascrizione non trovata: ${file}`);
  const messages: string[] = [];
  let used = 0;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.includes('"type":"user"')) continue;
    let row: { type?: string; isSidechain?: boolean; origin?: { kind?: string }; timestamp?: string; message?: { content?: unknown } };
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (row.type !== 'user' || row.isSidechain || (row.origin && row.origin.kind !== 'human')) continue;
    const c = row.message?.content;
    const text = (typeof c === 'string'
      ? c
      : Array.isArray(c)
        ? c.filter((p: { type?: string }) => p.type === 'text').map((p: { text?: string }) => p.text ?? '').join('\n')
        : ''
    ).trim();
    if (!text || text.startsWith('<')) continue;
    const out = `[${(row.timestamp ?? '').slice(0, 10)}] ${text.slice(0, 600)}${text.length > 600 ? ' …' : ''}`;
    used += out.length;
    if (used > maxChars) {
      messages.push('… (troncato: usa --max per leggerne di più)');
      break;
    }
    messages.push(out);
  }
  return messages;
}
