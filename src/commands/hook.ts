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
 * Run by the Claude Code hooks, which pass a JSON on standard input.
 * Returns the text to print: for `session-start` Claude Code adds it to the agent's context.
 * It must never disturb the session: any problem (folder without a repo, without a memory, malformed
 * JSON) ends in a silent exit.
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
    if (event === 'session-end') {
      const status = getStatus(target).memory;
      if (status) recordSessionEnd(memory.config.id, root, input.session_id, status.pending_commits, now);
      return '';
    }

    // Recorded before reading the status: a resumed session must not be counted among those closed without a wrap.
    recordSessionStart(memory.config.id, root, input.session_id, now);
    const status = getStatus(target).memory;
    if (!status) return '';
    const lines: string[] = [];
    if (status.unwrapped_sessions.length) {
      const n = status.unwrapped_sessions.length;
      lines.push(`${n === 1 ? 'A previous session was' : `${n} previous sessions were`} closed without /pullmino-wrap.`);
    }
    if (status.pending_commits.length) {
      lines.push(`This project's PullMino memory does not record ${status.pending_commits.length} ${status.pending_commits.length === 1 ? 'commit' : 'commits'} yet: /pullmino-wrap catches them up.`);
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
 * Adds (or removes) the PullMino hooks in a Claude Code settings file.
 * The rest of the file is not touched; running the command again creates no duplicates.
 */
export function installHooks(settingsFile: string, options: { remove?: boolean } = {}): { file: string; changed: boolean; events: string[] } {
  let settings: Record<string, unknown> = {};
  if (fs.existsSync(settingsFile)) {
    // An unreadable settings file must not be overwritten: better to stop.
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
      // Session-end hooks have little time: the explicit timeout extends it.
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
