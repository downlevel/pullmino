import fs from 'node:fs';
import path from 'node:path';
import { MEMORY_FILES, type MemoryFile } from '../core/project.js';
import { parseMemory, type MemoryDoc } from './sections.js';

export interface LoadedFile {
  text: string;
  doc: MemoryDoc;
}

export function loadMemoryFiles(memoryDir: string): Map<MemoryFile, LoadedFile> {
  const files = new Map<MemoryFile, LoadedFile>();
  for (const name of MEMORY_FILES) {
    const full = path.join(memoryDir, name);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, 'utf8');
    files.set(name, { text, doc: parseMemory(text) });
  }
  return files;
}

/** Righe massime indicative per file; per le decisioni il limite è per voce. */
export const LINE_LIMITS: Record<MemoryFile, number> = {
  'OVERVIEW.md': 60,
  'ARCHITECTURE.md': 120,
  'DECISIONS.md': 15,
  'JOURNAL.md': 150,
  'NEXT.md': 50,
  'HOTSPOTS.md': 60,
};
