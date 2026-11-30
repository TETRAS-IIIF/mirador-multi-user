/**
 * The user's model choice in the assistant panel: kept in localStorage, and
 * by the assistant per user (lastUsed), so every browser starts with it.
 */
const KEY = 'mmu.assistant.model';

export function savedModel(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveModel(model: string) {
  try {
    localStorage.setItem(KEY, model);
  } catch {
    // Private mode: the choice only lasts for the page.
  }
}

/** The saved model when still allowed, else the instance default. */
export function pickModel(
  saved: string | null,
  allowed: { id: string }[],
  fallback: string,
): string {
  return saved && allowed.some((m) => m.id === saved) ? saved : fallback;
}

/**
 * The model the panel starts with: the last one the user picked on any
 * browser or device (kept by the assistant), else this browser's choice,
 * else the instance default. Only allowed models are used.
 */
export function initialModel(
  list: { default: string; models: { id: string }[]; lastUsed?: string | null },
  saved: string | null = savedModel(),
): string {
  const allowed = (id: string | null | undefined): id is string =>
    Boolean(id) && list.models.some((m) => m.id === id);
  if (allowed(list.lastUsed)) return list.lastUsed;
  return pickModel(saved, list.models, list.default);
}
