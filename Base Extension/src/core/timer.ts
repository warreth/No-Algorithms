import {
  DEFAULT_TIMER_SETTINGS,
  type TimerSettings,
  loadTimerSettings,
  subscribeTimerSettings
} from "./timer-settings.ts";

/** Unobtrusive fixed page timer; persists its start across SPA reloads. */
const STORAGE_KEY = "noalg_timer_start";
const TIMER_ID = "noalg-page-timer";
const LONG_THRESHOLD_SECONDS = 300;
const GROW_STEP_SECONDS = 180;
const GROW_STEP_SCALE = 0.2;

export function formatElapsed(elapsedSeconds: number): string {
  const safe = Math.max(0, Math.floor(elapsedSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;

  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}

export function computeTimerScale(elapsedSeconds: number, growOverTime: boolean): number {
  if (!growOverTime) return 1;
  const safe = Math.max(0, Math.floor(elapsedSeconds));
  return Number((1 + GROW_STEP_SCALE * Math.floor(safe / GROW_STEP_SECONDS)).toFixed(2));
}

export interface PageTimerOptions {
  now?: () => number;
  settings?: TimerSettings;
}

export class PageTimer {
  private startTime: number;
  private el: HTMLElement | null = null;
  private intervalId: number | null = null;
  private settings: TimerSettings;
  private unsubscribe: (() => void) | null = null;
  private readonly now: () => number;
  private stopped = false;

  private readonly hasExplicitSettings: boolean;

  constructor(options: PageTimerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.hasExplicitSettings = Boolean(options.settings);
    this.settings = options.settings ? { ...options.settings } : { ...DEFAULT_TIMER_SETTINGS };

    const saved = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(STORAGE_KEY) : null;
    const parsed = saved ? parseInt(saved, 10) : NaN;
    this.startTime = Number.isFinite(parsed) ? parsed : this.now();
    if (!Number.isFinite(parsed) && typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(STORAGE_KEY, String(this.startTime));
    }
  }

  start(): void {
    this.stopped = false;

    if (!this.unsubscribe) {
      this.unsubscribe = subscribeTimerSettings((next) => {
        if (!this.stopped) this.applySettings(next);
      });
    }

    if (this.hasExplicitSettings) {
      this.applySettings(this.settings);
      return;
    }

    void loadTimerSettings().then((loaded) => {
      if (!this.stopped) this.applySettings(loaded);
    });
  }

  applySettings(settings: TimerSettings): void {
    this.settings = { ...settings };

    if (!this.settings.enabled) {
      this.clearInterval();
      this.unmount();
      return;
    }

    this.mount();
    if (this.intervalId === null) {
      this.intervalId = window.setInterval(() => this.render(), 1000);
    }
    this.render();
  }

  private mount(): void {
    if (!document.body) return;
    if (this.el && document.body.contains(this.el)) return;

    const existing = document.getElementById(TIMER_ID);
    if (existing) {
      this.el = existing;
      return;
    }

    const el = document.createElement("div");
    el.id = TIMER_ID;
    el.title = "Time spent on this page";
    document.body.appendChild(el);
    this.el = el;
  }

  private unmount(): void {
    document.getElementById(TIMER_ID)?.remove();
    this.el?.remove();
    this.el = null;
  }

  private clearInterval(): void {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  private render(): void {
    if (!this.settings.enabled) return;
    if (!this.el || (document.body && !document.body.contains(this.el))) {
      this.mount();
    }
    if (!this.el) return;

    const elapsed = Math.floor((this.now() - this.startTime) / 1000);
    this.el.textContent = formatElapsed(elapsed);

    const long = elapsed > LONG_THRESHOLD_SECONDS;
    this.el.classList.toggle("noalg-timer--long", long);
    this.el.setAttribute("data-noalg-grow", this.settings.growOverTime ? "1" : "0");

    const scale = computeTimerScale(elapsed, this.settings.growOverTime);
    this.el.style.transform = `scale(${scale})`;
  }

  reset(): void {
    this.startTime = this.now();
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(STORAGE_KEY, String(this.startTime));
    }
    if (this.settings.enabled) this.render();
  }

  stop(): void {
    this.stopped = true;
    this.clearInterval();
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.unmount();
  }
}
