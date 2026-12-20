// Unit tests for timer formatting, scaling, storage persistence, and live updates.
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {
  DEFAULT_TIMER_SETTINGS,
  TIMER_SETTINGS_KEY,
  loadTimerSettings,
  normalizeTimerSettings,
  saveTimerSettings
} from "../src/core/timer-settings.ts";
import { PageTimer, computeTimerScale, formatElapsed } from "../src/core/timer.ts";

// --- pure helpers --------------------------------------------------------

assert.equal(formatElapsed(0), "0:00");
assert.equal(formatElapsed(-5), "0:00");
assert.equal(formatElapsed(65), "1:05");
assert.equal(formatElapsed(3661), "1:01:01");

assert.equal(computeTimerScale(0, true), 1);
assert.equal(computeTimerScale(179, true), 1);
assert.equal(computeTimerScale(180, true), 1.2);
assert.equal(computeTimerScale(360, true), 1.4);
assert.equal(computeTimerScale(600, true), 1.6);
assert.equal(computeTimerScale(600, false), 1);
assert.equal(computeTimerScale(3600, false), 1);

assert.deepEqual(normalizeTimerSettings(null), DEFAULT_TIMER_SETTINGS);
assert.deepEqual(normalizeTimerSettings({ enabled: false }), { enabled: false, growOverTime: true });
assert.deepEqual(normalizeTimerSettings({ growOverTime: "nope" }), DEFAULT_TIMER_SETTINGS);

async function run(): Promise<void> {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://example.com" });
  const listeners: Array<(changes: Record<string, { newValue?: unknown }>, area: string) => void> = [];
  const store: Record<string, unknown> = {};

  const g = globalThis as Record<string, unknown>;
  const prevWindow = g.window;
  const prevDocument = g.document;
  const prevSessionStorage = g.sessionStorage;
  const prevChrome = g.chrome;

  g.window = dom.window;
  g.document = dom.window.document;
  g.sessionStorage = dom.window.sessionStorage;
  g.chrome = {
    runtime: { lastError: null },
    storage: {
      sync: {
        get: (key: string, cb: (items: Record<string, unknown>) => void) => {
          cb(key in store ? { [key]: store[key] } : {});
        },
        set: (items: Record<string, unknown>, cb?: () => void) => {
          const changes: Record<string, { newValue?: unknown }> = {};
          for (const [k, v] of Object.entries(items)) {
            store[k] = v;
            changes[k] = { newValue: v };
          }
          for (const fn of listeners) fn(changes, "sync");
          cb?.();
        }
      },
      onChanged: {
        addListener: (fn: (changes: Record<string, { newValue?: unknown }>, area: string) => void) => {
          listeners.push(fn);
        },
        removeListener: (fn: (changes: Record<string, { newValue?: unknown }>, area: string) => void) => {
          const idx = listeners.indexOf(fn);
          if (idx >= 0) listeners.splice(idx, 1);
        }
      }
    }
  };

  try {
    let fakeNow = 1_000_000;
    dom.window.sessionStorage.setItem("noalg_timer_start", String(fakeNow));

    const initial = await loadTimerSettings();
    assert.deepEqual(initial, { enabled: true, growOverTime: true });

    const timer = new PageTimer({ now: () => fakeNow });
    timer.start();
    await new Promise((r) => setTimeout(r, 20));

    const el1 = dom.window.document.getElementById("noalg-page-timer");
    assert.ok(el1, "timer mounts when enabled");
    assert.equal(el1.textContent, "0:00");
    assert.equal(el1.style.transform, "scale(1)");

    // Advance 10 minutes (600s): grows and adds long class.
    fakeNow += 600_000;
    timer.applySettings({ enabled: true, growOverTime: true });
    const elLong = dom.window.document.getElementById("noalg-page-timer");
    assert.ok(elLong);
    assert.equal(elLong.textContent, "10:00");
    assert.equal(elLong.style.transform, "scale(1.6)");
    assert.ok(elLong.classList.contains("noalg-timer--long"), "long emphasis class added past 5 min");

    // Disable growOverTime via real saveTimerSettings -> triggers onChanged live.
    await saveTimerSettings({ growOverTime: false });
    assert.equal(elLong.style.transform, "scale(1)", "scale resets to 1 when growth is disabled");
    assert.equal(elLong.getAttribute("data-noalg-grow"), "0");
    assert.ok(elLong.classList.contains("noalg-timer--long"), "time emphasis still tracks elapsed time");

    // Disable timer completely via storage update.
    await saveTimerSettings({ enabled: false });
    assert.equal(dom.window.document.getElementById("noalg-page-timer"), null, "timer removed when disabled");
    assert.deepEqual(store[TIMER_SETTINGS_KEY], { enabled: false, growOverTime: false });

    // Re-enable timer with growth off.
    await saveTimerSettings({ enabled: true });
    const elRe = dom.window.document.getElementById("noalg-page-timer");
    assert.ok(elRe, "timer remounts when re-enabled");
    assert.equal(elRe.style.transform, "scale(1)", "growth preference persists across disable/enable");

    timer.stop();
    assert.equal(dom.window.document.getElementById("noalg-page-timer"), null, "stop unmounts timer");
    assert.equal(listeners.length, 0, "stop removes storage listener");
  } finally {
    g.window = prevWindow;
    g.document = prevDocument;
    g.sessionStorage = prevSessionStorage;
    g.chrome = prevChrome;
  }

  console.log("timer.test: all assertions passed");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
