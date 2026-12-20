// ============================================================
// No Algorithms - content-script bootstrap.
// Engine starts at document_start for instant redirects; timer
// mounts once document.body exists.
// ============================================================
import { Engine } from "./core/engine.ts";
import { getActiveRules } from "./core/registry.ts";
import { PageTimer } from "./core/timer.ts";

const engine = new Engine(location, getActiveRules(location.hostname));
engine.start();

const startTimer = () => {
  new PageTimer().start();
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startTimer, { once: true });
} else {
  startTimer();
}
