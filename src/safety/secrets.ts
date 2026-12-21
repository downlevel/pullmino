/** Filtro dei segreti: si applica a ciò che va all'agente e a ciò che viene scritto nella memoria. */
interface Pattern {
  name: string;
  re: RegExp;
  /** Indice del gruppo da oscurare; senza, si oscura tutta la corrispondenza. */
  group?: number;
}

const PATTERNS: Pattern[] = [
  { name: 'chiave privata PEM', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
  { name: 'chiave AWS', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: 'token GitHub', re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g },
  { name: 'chiave Anthropic', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { name: 'chiave OpenAI', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}/g },
  { name: 'chiave Stripe', re: /\b(?:sk|rk|pk)_(?:live|test)_[0-9a-zA-Z]{16,}\b/g },
  { name: 'token Slack', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: 'chiave Google', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'JWT', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { name: 'credenziali in un URL', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:([^\s@/]{3,})@/gi, group: 1 },
  {
    name: 'valore di un segreto',
    // Anche dentro nomi composti: SECRET_KEY, DB_PASSWORD, stripeApiKey…
    re: /(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)[A-Za-z0-9_]*["']?\s*[:=]\s*["']?([^\s"'`,;<>(){}\[\]]{12,})/gi,
    group: 1,
  },
];

const PLACEHOLDER = /^(?:x{4,}|\*{4,}|\.{3,}|<.*>|\$\{?[A-Z_]+\}?|changeme|inserire.*|your[_-].*|example.*|process\.env.*|os\.environ.*|\[REDACTED\])$/i;

export interface Redaction {
  text: string;
  /** Tipi di segreto trovati, uno per corrispondenza. */
  found: string[];
}

export function redactSecrets(text: string): Redaction {
  const found: string[] = [];
  let out = text;
  for (const { name, re, group } of PATTERNS) {
    out = out.replace(re, (...args: unknown[]) => {
      const match = args[0] as string;
      if (group === undefined) {
        found.push(name);
        return '[REDACTED]';
      }
      const value = args[group] as string | undefined;
      // Una parola normale dopo "password:" non è un segreto: serve almeno una cifra, o una stringa lunga.
      if (!value || PLACEHOLDER.test(value) || (name === 'valore di un segreto' && !/\d/.test(value) && value.length < 20)) return match;
      found.push(name);
      return match.replace(value, '[REDACTED]');
    });
  }
  return { text: out, found };
}
