import fs from 'node:fs';
import { writeFileAtomic } from '../core/paths.js';
import { loadProject } from '../core/project.js';
import { recordSessionEnd, recordSessionStart } from '../core/sessionLog.js';
import { getStatus } from './status.js';

export const HOOK_EVENTS = ['session-start', 'session-end'] as const;
export type HookEvent = (typeof HOOK_EVENTS)[number];

interface HookInput {
  session_id?: string;
  cwd?: string;
}

/**
 * Eseguito dagli hook di Claude Code, che passano un JSON sullo standard input.
 * Restituisce il testo da stampare: per `session-start` Claude Code lo aggiunge al contesto dell'agente.
 * Non deve mai disturbare la sessione: qualunque problema (cartella senza repo, senza memoria, JSON
 * malformato) finisce in un'uscita silenziosa.
 */
export function runHook(event: HookEvent, rawInput: string, now = new Date()): string {
  let input: HookInput;
  try {
    input = JSON.parse(rawInput) as HookInput;
  } catch {
    return '';
  }
  if (!input.session_id || !input.cwd || !fs.existsSync(input.cwd)) return '';
  try {
    const target = { cwd: input.cwd };
    const { root, memory } = loadProject(target);
    if (!memory) return '';
    const status = getStatus(target).memory;
    if (!status) return '';

    if (event === 'session-end') {
      recordSessionEnd(memory.config.id, root, input.session_id, status.pending_commits, now);
      return '';
    }

    recordSessionStart(memory.config.id, root, input.session_id, now);
    const lines: string[] = [];
    if (status.unwrapped_sessions.length) {
      const n = status.unwrapped_sessions.length;
      lines.push(`${n === 1 ? 'Una sessione precedente è stata chiusa' : `${n} sessioni precedenti sono state chiuse`} senza /pullmino-wrap.`);
    }
    if (status.pending_commits.length) {
      lines.push(`La memoria PullMino di questo progetto non registra ancora ${status.pending_commits.length} commit: /pullmino-wrap li recupera.`);
    }
    return lines.length ? `PullMino: ${lines.join(' ')}\n` : '';
  } catch {
    return '';
  }
}

const COMMANDS: Record<string, string> = {
  SessionStart: 'pullmino hook session-start',
  SessionEnd: 'pullmino hook session-end',
};

interface HookGroup {
  matcher?: string;
  hooks?: { type?: string; command?: string; timeout?: number }[];
}

const isOurs = (group: HookGroup) => (group.hooks ?? []).some((h) => (h.command ?? '').startsWith('pullmino hook '));

/**
 * Aggiunge (o toglie) gli hook di PullMino in un file di impostazioni di Claude Code.
 * Il resto del file non viene toccato; ripetere il comando non crea duplicati.
 */
export function installHooks(settingsFile: string, options: { remove?: boolean } = {}): { file: string; changed: boolean; events: string[] } {
  let settings: Record<string, unknown> = {};
  if (fs.existsSync(settingsFile)) {
    // Un file di impostazioni non leggibile non va sovrascritto: meglio fermarsi.
    settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as Record<string, unknown>;
  }
  const hooks = { ...((settings.hooks as Record<string, HookGroup[]> | undefined) ?? {}) };
  const events: string[] = [];
  for (const [event, command] of Object.entries(COMMANDS)) {
    const groups = hooks[event] ?? [];
    const others = groups.filter((g) => !isOurs(g));
    const present = others.length !== groups.length;
    if (options.remove) {
      if (!present) continue;
      if (others.length) hooks[event] = others;
      else delete hooks[event];
      events.push(event);
    } else if (!present) {
      // Gli hook di fine sessione hanno poco tempo a disposizione: il timeout esplicito lo allunga.
      hooks[event] = [...groups, { hooks: [{ type: 'command', command, timeout: 15 }] }];
      events.push(event);
    }
  }
  if (!events.length) return { file: settingsFile, changed: false, events };
  const next = { ...settings };
  if (Object.keys(hooks).length) next.hooks = hooks;
  else delete next.hooks;
  writeFileAtomic(settingsFile, JSON.stringify(next, null, 2) + '\n');
  return { file: settingsFile, changed: true, events };
}
