import picomatch from 'picomatch';

/** Files not worth showing line by line: they are summed up in one line. */
const NOISE = [
  '**/package-lock.json', '**/yarn.lock', '**/pnpm-lock.yaml', '**/bun.lockb', '**/*.lock',
  '**/dist/**', '**/build/**', '**/out/**', '**/.next/**', '**/node_modules/**', '**/vendor/**',
  '**/__pycache__/**', '**/*.min.js', '**/*.min.css', '**/*.map',
  '**/*.{png,jpg,jpeg,gif,webp,ico,svg,pdf,zip,gz,tar,woff,woff2,ttf,eot,mp4,mp3,db,sqlite}',
];

/** Files that may contain secrets: their content is never read. */
const SECRET_FILES = ['**/.env', '**/.env.*', '**/*.pem', '**/*.key', '**/id_rsa*', '**/*.p12', '**/secrets.*'];
const SECRET_EXCEPTIONS = ['**/.env.example', '**/.env.sample', '**/.env.template'];

const withAnyDepth = (patterns: string[]) => patterns.flatMap((p) => (p.startsWith('**/') ? [p] : [p, `**/${p}`]));

export type Skip = 'secret' | 'ignored' | null;

/** Tells whether a file's content should be skipped, and why. */
export function makeSkipper(userIgnore: string[] = []): (file: string) => Skip {
  const opts = { dot: true };
  const isSecret = picomatch(SECRET_FILES, opts);
  const isException = picomatch(SECRET_EXCEPTIONS, opts);
  const isNoise = picomatch([...NOISE, ...withAnyDepth(userIgnore)], opts);
  return (file) => {
    if (isSecret(file) && !isException(file)) return 'secret';
    if (isNoise(file)) return 'ignored';
    return null;
  };
}
