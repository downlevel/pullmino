import { commitsIn, headShort, isAncestor, type Commit } from '../git/git.js';
import { readLocalState, writeLocalState, type OpenSession, type UnwrappedSession } from './project.js';

/** Sessions idle for longer than this are forgotten (or were abandoned without going through the hook). */
const STALE_DAYS = 30;

/**
 * Notes HEAD at the start of a session. A session that was closed and is now resumed (same id)
 * keeps the start noted the first time, so its earlier commits still count as its own; it is open again,
 * so it no longer counts among those closed without a wrap.
 */
export function recordSessionStart(id: string, root: string, sessionId: string, now = new Date()): OpenSession {
  const state = readLocalState(id);
  const sessions = { ...(state.sessions ?? {}) };
  const limit = now.getTime() - STALE_DAYS * 86_400_000;
  for (const [key, s] of Object.entries(sessions)) {
    if (new Date(s.ended_at ?? s.started_at).getTime() < limit) delete sessions[key];
  }
  const known = sessions[sessionId];
  const session: OpenSession = known ? { started_at: known.started_at, head: known.head } : { started_at: now.toISOString(), head: headShort(root) };
  sessions[sessionId] = session;
  const unwrapped = (state.unwrapped ?? []).filter((u) => u.session_id !== sessionId);
  writeLocalState(id, { ...state, sessions, unwrapped });
  return session;
}

/** Commits made inside a session, excluding those that touch only the memory. */
export function sessionCommits(root: string, session: OpenSession): Commit[] | null {
  if (!session.head) return commitsIn(root, []);
  // If the start is no longer in the history (rebase, reset) there is no telling which commits belong to the session.
  if (!isAncestor(root, session.head)) return null;
  return commitsIn(root, [`${session.head}..HEAD`]);
}

/**
 * Closes a session. If it left commits the memory does not cover, it is noted among those without a wrap.
 * `pending` are the commits the journal does not record yet.
 */
export function recordSessionEnd(id: string, root: string, sessionId: string, pending: Commit[], now = new Date()): UnwrappedSession | null {
  const state = readLocalState(id);
  const session = state.sessions?.[sessionId];
  if (!session) return null;
  // The record stays, marked as closed: if the session is resumed it keeps its start.
  const sessions = { ...state.sessions, [sessionId]: { ...session, ended_at: now.toISOString() } };
  const pendingHashes = new Set(pending.map((c) => c.hash));
  const left = (sessionCommits(root, session) ?? []).filter((c) => pendingHashes.has(c.hash));
  const to = headShort(root);
  let entry: UnwrappedSession | null = null;
  let unwrapped = state.unwrapped ?? [];
  if (left.length && to) {
    entry = { session_id: sessionId, started_at: session.started_at, ended_at: now.toISOString(), from: session.head, to, commits: left.length };
    // A session resumed and closed again replaces its earlier note.
    unwrapped = [...unwrapped.filter((u) => u.session_id !== sessionId), entry];
  }
  writeLocalState(id, { ...state, sessions, unwrapped });
  return entry;
}

/** Sessions without a wrap that still have unrecorded commits: the others were caught up by a later wrap. */
export function openUnwrapped(root: string, list: UnwrappedSession[], pending: Commit[]): UnwrappedSession[] {
  if (!list.length || !pending.length) return [];
  const pendingHashes = new Set(pending.map((c) => c.hash));
  const result: UnwrappedSession[] = [];
  for (const u of list) {
    const range = u.from && isAncestor(root, u.from) ? [`${u.from}..${u.to}`] : null;
    const commits = range && isAncestor(root, u.to) ? commitsIn(root, range) : null;
    // History rewritten: it can no longer be checked, so it stays flagged while there are commits to cover.
    const left = commits ? commits.filter((c) => pendingHashes.has(c.hash)).length : u.commits;
    if (left) result.push({ ...u, commits: left });
  }
  return result;
}

/** Removes from the local state the sessions without a wrap that have been caught up. */
export function pruneUnwrapped(id: string, root: string, pending: Commit[]): void {
  const state = readLocalState(id);
  if (!state.unwrapped?.length) return;
  const left = openUnwrapped(root, state.unwrapped, pending);
  if (left.length !== state.unwrapped.length) writeLocalState(id, { ...state, unwrapped: left });
}
