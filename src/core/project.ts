import fs from 'node:fs';
import path from 'node:path';
import { repoRootOf } from '../git/git.js';
import { readProjectConfig, type Mode, type ProjectConfig } from './config.js';
import { PullminoError } from './errors.js';
import { localStatePath, readJson, vaultDir, writeJson } from './paths.js';
import { findByName, findByPath } from './registry.js';

export const MEMORY_FILES = [
  'OVERVIEW.md',
  'ARCHITECTURE.md',
  'DECISIONS.md',
  'JOURNAL.md',
  'NEXT.md',
  'HOTSPOTS.md',
] as const;
export type MemoryFile = (typeof MEMORY_FILES)[number];

export interface Target {
  /** -C: percorso di un repo. */
  cwd?: string;
  /** -p: nome di un progetto nel registro. */
  project?: string;
}

export interface Memory {
  dir: string;
  mode: Mode;
  config: ProjectConfig;
}

export interface Project {
  root: string;
  memory: Memory | null;
}

export function resolveRoot(target: Target = {}): string {
  if (target.project) {
    const entry = findByName(target.project);
    if (!entry) throw new PullminoError(`nessun progetto registrato con il nome "${target.project}".`);
    return repoRootOf(entry.path);
  }
  return repoRootOf(path.resolve(target.cwd ?? process.cwd()));
}

/** Memoria nel repo (public) oppure, tramite il registro, nel vault (private). */
export function locateMemory(root: string): Memory | null {
  const inRepo = path.join(root, '.pullmino');
  if (fs.existsSync(path.join(inRepo, 'config.yml'))) {
    return { dir: inRepo, mode: 'public', config: readProjectConfig(inRepo) };
  }
  const entry = findByPath(root);
  if (entry) {
    const dir = vaultDir(entry.id);
    if (fs.existsSync(path.join(dir, 'config.yml'))) {
      return { dir, mode: 'private', config: readProjectConfig(dir) };
    }
  }
  return null;
}

export function loadProject(target: Target = {}): Project {
  const root = resolveRoot(target);
  return { root, memory: locateMemory(root) };
}

export function requireMemory(target: Target = {}): { root: string; memory: Memory } {
  const { root, memory } = loadProject(target);
  if (!memory) {
    throw new PullminoError(
      `nessuna memoria PullMino per ${root}. Creala con /pullmino-bootstrap oppure \`pullmino init\`.`,
    );
  }
  return { root, memory };
}

/** Una sessione di Claude Code aperta: serve a sapere quali commit sono nati al suo interno. */
export interface OpenSession {
  started_at: string;
  /** HEAD all'inizio della sessione (null se il repo non aveva commit). */
  head: string | null;
}

/** Una sessione chiusa lasciando commit che la memoria non registra. */
export interface UnwrappedSession {
  session_id: string;
  started_at: string;
  ended_at: string;
  from: string | null;
  to: string;
  commits: number;
}

export interface LocalState {
  last_tour?: string;
  last_tour_commit?: string | null;
  sessions?: Record<string, OpenSession>;
  unwrapped?: UnwrappedSession[];
}

export const readLocalState = (id: string) => readJson<LocalState>(localStatePath(id), {});
export const writeLocalState = (id: string, state: LocalState) => writeJson(localStatePath(id), state);
