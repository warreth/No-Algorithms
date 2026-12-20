/**
 * Shared timer preferences persisted via chrome.storage.sync (falling back
 * to chrome.storage.local when sync is unavailable).
 */
export interface TimerSettings {
  enabled: boolean;
  growOverTime: boolean;
}

export const TIMER_SETTINGS_KEY = "noalg_timer_settings";

export const DEFAULT_TIMER_SETTINGS: TimerSettings = {
  enabled: true,
  growOverTime: true
};

type StorageAreaLike = {
  get: (key: string, cb: (items: Record<string, unknown>) => void) => void;
  set: (items: Record<string, unknown>, cb?: () => void) => void;
};

type StorageChangeRecord = Record<string, { newValue?: unknown; oldValue?: unknown }>;

function getStorageArea(): StorageAreaLike | null {
  if (typeof chrome === "undefined" || !chrome.storage) return null;
  if (chrome.storage.sync) return chrome.storage.sync as unknown as StorageAreaLike;
  if (chrome.storage.local) return chrome.storage.local as unknown as StorageAreaLike;
  return null;
}

export function normalizeTimerSettings(raw: unknown): TimerSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_TIMER_SETTINGS };
  }
  const obj = raw as Partial<TimerSettings>;
  return {
    enabled: typeof obj.enabled === "boolean" ? obj.enabled : DEFAULT_TIMER_SETTINGS.enabled,
    growOverTime:
      typeof obj.growOverTime === "boolean"
        ? obj.growOverTime
        : DEFAULT_TIMER_SETTINGS.growOverTime
  };
}

export function loadTimerSettings(): Promise<TimerSettings> {
  const area = getStorageArea();
  if (!area) return Promise.resolve({ ...DEFAULT_TIMER_SETTINGS });

  return new Promise((resolve) => {
    try {
      area.get(TIMER_SETTINGS_KEY, (items) => {
        if (typeof chrome !== "undefined" && chrome.runtime?.lastError) {
          resolve({ ...DEFAULT_TIMER_SETTINGS });
          return;
        }
        resolve(normalizeTimerSettings(items?.[TIMER_SETTINGS_KEY]));
      });
    } catch {
      resolve({ ...DEFAULT_TIMER_SETTINGS });
    }
  });
}

export async function saveTimerSettings(
  partial: Partial<TimerSettings>
): Promise<TimerSettings> {
  const current = await loadTimerSettings();
  const next: TimerSettings = {
    enabled: typeof partial.enabled === "boolean" ? partial.enabled : current.enabled,
    growOverTime:
      typeof partial.growOverTime === "boolean" ? partial.growOverTime : current.growOverTime
  };

  const area = getStorageArea();
  if (!area) return next;

  await new Promise<void>((resolve) => {
    try {
      area.set({ [TIMER_SETTINGS_KEY]: next }, () => resolve());
    } catch {
      resolve();
    }
  });

  return next;
}

export function subscribeTimerSettings(
  callback: (settings: TimerSettings) => void
): () => void {
  if (typeof chrome === "undefined" || !chrome.storage?.onChanged?.addListener) {
    return () => {};
  }

  const listener = (changes: StorageChangeRecord, areaName: string) => {
    if (areaName !== "sync" && areaName !== "local") return;
    if (!(TIMER_SETTINGS_KEY in changes)) return;
    callback(normalizeTimerSettings(changes[TIMER_SETTINGS_KEY].newValue));
  };

  chrome.storage.onChanged.addListener(listener);
  return () => {
    chrome.storage.onChanged?.removeListener?.(listener);
  };
}
