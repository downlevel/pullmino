import pc from 'picocolors';

/** Resa essenziale del markdown nel terminale: titoli, grassetti, codice, elenchi. */
export function renderMarkdown(text: string): string {
  let inFence = false;
  return text
    .split('\n')
    .filter((line) => !/^<!--\s*(pm:|pullmino:)/.test(line))
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
        return pc.dim(line);
      }
      if (inFence) return pc.cyan(line);
      const heading = line.match(/^(#{1,4})\s+(.*)$/);
      if (heading) return heading[1]?.length === 1 ? pc.bold(pc.underline(heading[2] ?? '')) : pc.bold(heading[2] ?? '');
      return line
        .replace(/\*\*(.+?)\*\*/g, (_, s: string) => pc.bold(s))
        .replace(/`([^`]+)`/g, (_, s: string) => pc.cyan(s))
        .replace(/^(\s*)- \[ \]/, '$1☐')
        .replace(/^(\s*)- \[x\]/i, '$1☑')
        .replace(/^(\s*)- /, '$1• ');
    })
    .join('\n');
}
