// The editor's working copy: the files being edited and the version they started from (ADR-019), kept in this
// browser so a refresh or a closed tab doesn't lose work. localStorage can be unavailable, so failures are ignored.

export type WorkingCopy = { baseId: string | null; baseNumber: number | null; files: Record<string, string>; savedAt: number };

const key = (appId: string) => `lineform.editor.${appId}`;

export function loadWorkingCopy(appId: string): WorkingCopy | null {
  try {
    const raw = localStorage.getItem(key(appId));
    return raw ? (JSON.parse(raw) as WorkingCopy) : null;
  } catch {
    return null;
  }
}

export function saveWorkingCopy(appId: string, copy: Omit<WorkingCopy, "savedAt">) {
  try {
    localStorage.setItem(key(appId), JSON.stringify({ ...copy, savedAt: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function clearWorkingCopy(appId: string) {
  try {
    localStorage.removeItem(key(appId));
  } catch {}
}

/** Build messages look like "src/App.tsx:24:1: message"; split out the location when there is one. */
export function parseProblem(message: string): { path: string | null; line: number; column: number; text: string } {
  const m = message.match(/^([^:\s]+\.[a-z]+):(\d+):(\d+): ([\s\S]*)$/);
  return m ? { path: m[1]!, line: Number(m[2]), column: Number(m[3]), text: m[4]! } : { path: null, line: 1, column: 1, text: message };
}
