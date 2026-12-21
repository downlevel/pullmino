/** Secret filter: it applies to what goes to the agent and to what is written into the memory. */
interface Pattern {
  name: string;
  re: RegExp;
  /** Index of the group to redact; without it, the whole match is redacted. */
  group?: number;
}

const PATTERNS: Pattern[] = [
  { name: 'PEM private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
  { name: 'AWS key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: 'GitHub token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g },
  { name: 'Anthropic key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { name: 'OpenAI key', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{24,}/g },
  { name: 'Stripe key', re: /\b(?:sk|rk|pk)_(?:live|test)_[0-9a-zA-Z]{16,}\b/g },
  { name: 'Slack token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: 'Google key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'JWT', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { name: 'credentials in a URL', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:([^\s@/]{3,})@/gi, group: 1 },
  {
    name: 'secret value',
    // Also inside compound names: SECRET_KEY, DB_PASSWORD, stripeApiKey…
    re: /(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)[A-Za-z0-9_]*["']?\s*[:=]\s*["']?([^\s"'`,;<>(){}\[\]]{12,})/gi,
    group: 1,
  },
];

const PLACEHOLDER = /^(?:x{4,}|\*{4,}|\.{3,}|<.*>|\$\{?[A-Z_]+\}?|changeme|inserire.*|your[_-].*|example.*|process\.env.*|os\.environ.*|\[REDACTED\])$/i;

export interface Redaction {
  text: string;
  /** Kinds of secret found, one per match. */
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
      // An ordinary word after "password:" is not a secret: it needs at least one digit, or a long string.
      if (!value || PLACEHOLDER.test(value) || (name === 'secret value' && !/\d/.test(value) && value.length < 20)) return match;
      found.push(name);
      return match.replace(value, '[REDACTED]');
    });
  }
  return { text: out, found };
}
