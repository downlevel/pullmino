import { commitsIn, headShort, isAncestor, type Commit } from '../git/git.js';
import { readLocalState, writeLocalState, type OpenSession, type UnwrappedSession } from './project.js';

/** Le sessioni aperte più vecchie di così si considerano abbandonate (chiuse senza passare dall'hook). */
const STALE_DAYS = 30;

/** Annota l'HEAD all'inizio di una sessione. Una ripresa (`resume`) non sovrascrive l'inizio già annotato. */
export function recordSessionStart(id: string, root: string, sessionId: string, now = new Date()): OpenSession {
  const state = readLocalState(id);
  const sessions = { ...(state.sessions ?? {}) };
  const limit = now.getTime() - STALE_DAYS * 86_400_000;
  for (const [key, s] of Object.entries(sessions)) {
    if (new Date(s.started_at).getTime() < limit) delete sessions[key];
  }
  const session = sessions[sessionId] ?? { started_at: now.toISOString(), head: headShort(root) };
  sessions[sessionId] = session;
  writeLocalState(id, { ...state, sessions });
  return session;
}

/** Commit nati dentro una sessione, esclusi quelli che toccano solo la memoria. */
export function sessionCommits(root: string, session: OpenSession): Commit[] | null {
  if (!session.head) return commitsIn(root, []);
  // Se l'inizio non è più nella storia (rebase, reset) non si può dire quali commit siano della sessione.
  if (!isAncestor(root, session.head)) return null;
  return commitsIn(root, [`${session.head}..HEAD`]);
}

/**
 * Chiude una sessione. Se ha lasciato commit che la memoria non copre, la annota tra quelle senza wrap.
 * `pending` sono i commit che il diario non registra ancora.
 */
export function recordSessionEnd(id: string, root: string, sessionId: string, pending: Commit[], now = new Date()): UnwrappedSession | null {
  const state = readLocalState(id);
  const session = state.sessions?.[sessionId];
  if (!session) return null;
  const sessions = { ...state.sessions };
  delete sessions[sessionId];
  const pendingHashes = new Set(pending.map((c) => c.hash));
  const left = (sessionCommits(root, session) ?? []).filter((c) => pendingHashes.has(c.hash));
  const to = headShort(root);
  let entry: UnwrappedSession | null = null;
  let unwrapped = state.unwrapped ?? [];
  if (left.length && to) {
    entry = { session_id: sessionId, started_at: session.started_at, ended_at: now.toISOString(), from: session.head, to, commits: left.length };
    // Una sessione ripresa e richiusa sostituisce la sua annotazione precedente.
    unwrapped = [...unwrapped.filter((u) => u.session_id !== sessionId), entry];
  }
  writeLocalState(id, { ...state, sessions, unwrapped });
  return entry;
}

/** Sessioni senza wrap che hanno ancora commit non registrati: le altre sono state recuperate da un wrap successivo. */
export function openUnwrapped(root: string, list: UnwrappedSession[], pending: Commit[]): UnwrappedSession[] {
  if (!list.length || !pending.length) return [];
  const pendingHashes = new Set(pending.map((c) => c.hash));
  const result: UnwrappedSession[] = [];
  for (const u of list) {
    const range = u.from && isAncestor(root, u.from) ? [`${u.from}..${u.to}`] : null;
    const commits = range && isAncestor(root, u.to) ? commitsIn(root, range) : null;
    // Storia riscritta: non si può più verificare, quindi resta segnalata finché ci sono commit da coprire.
    const left = commits ? commits.filter((c) => pendingHashes.has(c.hash)).length : u.commits;
    if (left) result.push({ ...u, commits: left });
  }
  return result;
}

/** Toglie dallo stato locale le sessioni senza wrap ormai recuperate. */
export function pruneUnwrapped(id: string, root: string, pending: Commit[]): void {
  const state = readLocalState(id);
  if (!state.unwrapped?.length) return;
  const left = openUnwrapped(root, state.unwrapped, pending);
  if (left.length !== state.unwrapped.length) writeLocalState(id, { ...state, unwrapped: left });
}
