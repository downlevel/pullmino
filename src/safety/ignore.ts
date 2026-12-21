import picomatch from 'picomatch';

/** File che non ha senso mostrare riga per riga: si riassumono in una riga. */
const NOISE = [
  '**/package-lock.json', '**/yarn.lock', '**/pnpm-lock.yaml', '**/bun.lockb', '**/*.lock',
  '**/dist/**', '**/build/**', '**/out/**', '**/.next/**', '**/node_modules/**', '**/vendor/**',
  '**/__pycache__/**', '**/*.min.js', '**/*.min.css', '**/*.map',
  '**/*.{png,jpg,jpeg,gif,webp,ico,svg,pdf,zip,gz,tar,woff,woff2,ttf,eot,mp4,mp3,db,sqlite}',
];

/** File che possono contenere segreti: il contenuto non viene mai letto. */
const SECRET_FILES = ['**/.env', '**/.env.*', '**/*.pem', '**/*.key', '**/id_rsa*', '**/*.p12', '**/secrets.*'];
const SECRET_EXCEPTIONS = ['**/.env.example', '**/.env.sample', '**/.env.template'];

const withAnyDepth = (patterns: string[]) => patterns.flatMap((p) => (p.startsWith('**/') ? [p] : [p, `**/${p}`]));

export type Skip = 'segreto' | 'ignorato' | null;

/** Dice se il contenuto di un file va saltato, e perché. */
export function makeSkipper(userIgnore: string[] = []): (file: string) => Skip {
  const opts = { dot: true };
  const isSecret = picomatch(SECRET_FILES, opts);
  const isException = picomatch(SECRET_EXCEPTIONS, opts);
  const isNoise = picomatch([...NOISE, ...withAnyDepth(userIgnore)], opts);
  return (file) => {
    if (isSecret(file) && !isException(file)) return 'segreto';
    if (isNoise(file)) return 'ignorato';
    return null;
  };
}
