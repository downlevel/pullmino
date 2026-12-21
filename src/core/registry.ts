import { PullminoError } from './errors.js';
import type { Mode } from './config.js';
import { readJson, registryPath, writeJson } from './paths.js';

export interface RegistryEntry {
  id: string;
  name: string;
  path: string;
  mode: Mode;
  remote: string | null;
}

export const loadRegistry = (): RegistryEntry[] => readJson<RegistryEntry[]>(registryPath(), []);

export const findByPath = (root: string) => loadRegistry().find((p) => p.path === root) ?? null;
export const findByName = (name: string) => loadRegistry().find((p) => p.name === name) ?? null;

/** Adds or updates a project. The name is unique: it cannot point to two different paths. */
export function registerProject(entry: RegistryEntry): void {
  const list = loadRegistry();
  const clash = list.find((p) => p.name === entry.name && p.path !== entry.path);
  if (clash) {
    throw new PullminoError(`the name "${entry.name}" is already used by the project in ${clash.path}`);
  }
  const i = list.findIndex((p) => p.path === entry.path);
  if (i > -1) list[i] = entry;
  else list.push(entry);
  writeJson(registryPath(), list);
}
