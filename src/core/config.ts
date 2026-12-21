import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { z } from 'zod';
import { PullminoError } from './errors.js';
import { globalConfigPath } from './paths.js';

export const MODES = ['public', 'private'] as const;
export type Mode = (typeof MODES)[number];

export const projectConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  language: z.string().default('it'),
  /** Testo libero: vps, vercel, raspberry, locale… */
  deploy: z.string().default('other'),
  memory: z.object({ mode: z.enum(MODES).default('public') }).default({ mode: 'public' }),
  ignore: z.array(z.string()).default([]),
});
export type ProjectConfig = z.infer<typeof projectConfigSchema>;

export const globalConfigSchema = z.object({
  /** Cartella che contiene i progetti della flotta (M3). Nessun default: dipende dalla macchina. */
  fleet_dir: z.string().optional(),
  language: z.string().default('it'),
});
export type GlobalConfig = z.infer<typeof globalConfigSchema>;

function describe(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.') || '(radice)'}: ${i.message}`).join('; ');
}

export function readProjectConfig(memoryDir: string): ProjectConfig {
  const file = path.join(memoryDir, 'config.yml');
  let raw: unknown;
  try {
    // Schema "failsafe": ogni valore resta testo. Un id come 154159 o 1e5042 non deve diventare un numero.
    raw = YAML.parse(fs.readFileSync(file, 'utf8'), { schema: 'failsafe' });
  } catch (e) {
    throw new PullminoError(`impossibile leggere ${file}: ${(e as Error).message}`);
  }
  const parsed = projectConfigSchema.safeParse(raw ?? {});
  if (!parsed.success) throw new PullminoError(`${file} non è valido: ${describe(parsed.error)}`);
  return parsed.data;
}

export function serializeProjectConfig(config: ProjectConfig): string {
  const ordered: Record<string, unknown> = {
    id: config.id,
    name: config.name,
    ...(config.description ? { description: config.description } : {}),
    language: config.language,
    deploy: config.deploy,
    memory: { mode: config.memory.mode },
    ...(config.ignore.length ? { ignore: config.ignore } : {}),
  };
  return YAML.stringify(ordered);
}

export function readGlobalConfig(): GlobalConfig {
  const file = globalConfigPath();
  if (!fs.existsSync(file)) return globalConfigSchema.parse({});
  const parsed = globalConfigSchema.safeParse(YAML.parse(fs.readFileSync(file, 'utf8')) ?? {});
  if (!parsed.success) throw new PullminoError(`${file} non è valido: ${describe(parsed.error)}`);
  return parsed.data;
}
