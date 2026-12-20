import {
  loadTimerSettings,
  saveTimerSettings,
  subscribeTimerSettings,
  type TimerSettings
} from "./core/timer-settings.ts";

function syncControls(
  settings: TimerSettings,
  enabledInput: HTMLInputElement,
  growInput: HTMLInputElement,
  growRow: HTMLElement | null
): void {
  enabledInput.checked = settings.enabled;
  growInput.checked = settings.growOverTime;
  growInput.disabled = !settings.enabled;
  growRow?.classList.toggle("is-disabled", !settings.enabled);
}

async function initPopup(): Promise<void> {
  const enabledInput = document.getElementById("toggle-timer-enabled") as HTMLInputElement | null;
  const growInput = document.getElementById("toggle-timer-grow") as HTMLInputElement | null;
  const growRow = document.getElementById("row-timer-grow");
  const lockGuideBtn = document.getElementById("open-lock-guide");

  if (!enabledInput || !growInput) return;

  const initial = await loadTimerSettings();
  syncControls(initial, enabledInput, growInput, growRow);

  enabledInput.addEventListener("change", async () => {
    const next = await saveTimerSettings({ enabled: enabledInput.checked });
    syncControls(next, enabledInput, growInput, growRow);
  });

  growInput.addEventListener("change", async () => {
    const next = await saveTimerSettings({ growOverTime: growInput.checked });
    syncControls(next, enabledInput, growInput, growRow);
  });

  subscribeTimerSettings((next) => {
    syncControls(next, enabledInput, growInput, growRow);
  });

  lockGuideBtn?.addEventListener("click", () => {
    const url =
      typeof chrome !== "undefined" && chrome.runtime?.getURL
        ? chrome.runtime.getURL("sites/welcome/index.html")
        : "../welcome/index.html";
    if (typeof chrome !== "undefined" && chrome.tabs?.create) {
      chrome.tabs.create({ url });
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void initPopup(), { once: true });
} else {
  void initPopup();
}
