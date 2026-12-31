/**
 * Safe localStorage persistence for drafts, saved user ringtones, and UI theme.
 */

const KEYS = {
  DRAFT: 'ringtoneit:draft:v1',
  LIBRARY: 'ringtoneit:library:v1',
  THEME: 'ringtoneit:theme:v1',
  FACEPLATE: 'ringtoneit:faceplate:v1',
};

function safeGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function loadDraft() {
  const raw = safeGet(KEYS.DRAFT);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.rtttl === 'string') {
      return parsed;
    }
  } catch {
    // Ignore corrupted storage
  }
  return null;
}

export function saveDraft(rtttl, style) {
  return safeSet(
    KEYS.DRAFT,
    JSON.stringify({ rtttl, style, updatedAt: Date.now() })
  );
}

export function listSavedRingtones() {
  const raw = safeGet(KEYS.LIBRARY);
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveRingtoneToLibrary({ name, rtttl, style }) {
  const list = listSavedRingtones();
  const cleanName = (name || 'Untitled').trim();
  const existingIdx = list.findIndex(
    (item) => item.name.toLowerCase() === cleanName.toLowerCase()
  );

  const entry = {
    id:
      existingIdx !== -1
        ? list[existingIdx].id
        : `rt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    rtttl,
    style,
    updatedAt: Date.now(),
  };

  if (existingIdx !== -1) {
    list[existingIdx] = entry;
  } else {
    list.unshift(entry);
  }

  safeSet(KEYS.LIBRARY, JSON.stringify(list.slice(0, 50)));
  return entry;
}

export function deleteRingtoneFromLibrary(id) {
  const list = listSavedRingtones().filter((item) => item.id !== id);
  safeSet(KEYS.LIBRARY, JSON.stringify(list));
  return list;
}

export function loadTheme() {
  const stored = safeGet(KEYS.THEME);
  if (stored === 'dark' || stored === 'light') return stored;
  return null;
}

export function saveTheme(theme) {
  return safeSet(KEYS.THEME, theme);
}

const VALID_FACEPLATES = new Set(['navy', 'silver', 'crimson', 'teal']);

export function loadFaceplate() {
  const stored = safeGet(KEYS.FACEPLATE);
  return stored && VALID_FACEPLATES.has(stored) ? stored : 'navy';
}

export function saveFaceplate(faceplate) {
  return safeSet(KEYS.FACEPLATE, faceplate);
}
