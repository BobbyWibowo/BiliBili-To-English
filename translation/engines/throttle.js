(function () {
  const ROOT = (window.BTE = window.BTE || {});

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  ROOT.isExtensionAlive = function isExtensionAlive() {
    try {
      return !!(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id);
    } catch (_error) {
      return false;
    }
  };

  function parseRetryAfterMs(value) {
    if (value == null || value === "") return 0;
    const seconds = Number(value);
    if (Number.isFinite(seconds)) return Math.max(0, Math.round(seconds * 1000));
    const at = Date.parse(String(value));
    return Number.isFinite(at) ? Math.max(0, at - Date.now()) : 0;
  }

  const RateGovernor = {
    rateLimited(engine, retryAfterMs) {
      engine.consecutiveFailures = Math.min((engine.consecutiveFailures || 0) + 1, 6);
      engine.minIntervalMs = Math.min(
        engine.maxIntervalMs,
        Math.max(engine.minIntervalMs * 2, engine.baseIntervalMs * 2)
      );
      const delay = Number(retryAfterMs);
      if (Number.isFinite(delay) && delay > 0) {
        engine.retryAfterUntil = Math.max(engine.retryAfterUntil || 0, Date.now() + delay);
      }
    },

    success(engine) {
      engine.consecutiveFailures = 0;
      if (engine.retryAfterUntil && Date.now() >= engine.retryAfterUntil) engine.retryAfterUntil = 0;
      if (engine.minIntervalMs > engine.baseIntervalMs) {
        const step = Math.max(engine._recoveryStepMs || 20, Math.round(engine.minIntervalMs * 0.25));
        engine.minIntervalMs = Math.max(engine.baseIntervalMs, engine.minIntervalMs - step);
      }
    },

    jitter(engine) {
      if (!(engine.baseIntervalMs > 0) || engine.minIntervalMs <= engine.baseIntervalMs) return 0;
      return Math.random() * engine.minIntervalMs * 0.25;
    },

    schedule(engine, task, priority) {
      if (!engine._pq) engine._pq = [];
      return new Promise((resolve, reject) => {
        engine._pq.push({
          task,
          priority: Number(priority) || 0,
          seq: (engine._pqSeq = (engine._pqSeq || 0) + 1),
          resolve,
          reject,
        });
        this._pump(engine);
      });
    },

    maxConcurrent(engine) {
      const base =
        engine.baseMaxConcurrent > 0
          ? engine.baseMaxConcurrent
          : engine.maxConcurrent > 0
            ? engine.maxConcurrent
            : 4;
      if ((engine.consecutiveFailures || 0) > 0) return Math.max(1, Math.min(base, 1));
      return base;
    },

    async _pump(engine) {
      if (engine._pqPumping) return;
      engine._pqPumping = true;
      try {
        const queue = engine._pq;
        while (queue && queue.length) {
          let best = 0;
          for (let i = 1; i < queue.length; i += 1) {
            if (
              queue[i].priority > queue[best].priority ||
              (queue[i].priority === queue[best].priority && queue[i].seq < queue[best].seq)
            ) {
              best = i;
            }
          }
          const capacity = this.maxConcurrent(engine);
          const captionPriority = (ROOT.SchedulePriority && ROOT.SchedulePriority.CAPTION) || 100;
          const limit =
            queue[best].priority >= captionPriority ? capacity : Math.max(1, capacity - 1);
          if ((engine._pqInFlight || 0) >= limit) break;

          const item = queue.splice(best, 1)[0];
          const elapsed = Date.now() - (engine.lastRequestAt || 0);
          let waitMs = Math.max(0, (engine.minIntervalMs || 0) - elapsed);
          waitMs += this.jitter(engine) || 0;
          const retryWait = (engine.retryAfterUntil || 0) - Date.now();
          if (retryWait > waitMs) waitMs = retryWait;
          if (waitMs > 0) await sleep(waitMs);
          if (engine.retryAfterUntil && Date.now() >= engine.retryAfterUntil) {
            engine.retryAfterUntil = 0;
          }
          engine.lastRequestAt = Date.now();
          engine._pqInFlight = (engine._pqInFlight || 0) + 1;
          Promise.resolve()
            .then(() => item.task())
            .then(item.resolve, item.reject)
            .then(() => {
              engine._pqInFlight -= 1;
              this._pump(engine);
            });
        }
      } finally {
        engine._pqPumping = false;
      }
    },
  };

  ROOT.parseRetryAfterMs = parseRetryAfterMs;

  ROOT.buildTextGroups = function buildTextGroups(texts, limits, measure) {
    const maxItems = limits && limits.maxItems > 0 ? limits.maxItems : 25;
    const maxChars = limits && limits.maxChars > 0 ? limits.maxChars : 4000;
    const groups = [];
    let current = [];
    let chars = 0;
    texts.forEach((text) => {
      const add = typeof measure === "function" ? measure(text) : String(text || "").length;
      if (current.length > 0 && (current.length >= maxItems || chars + add > maxChars)) {
        groups.push(current);
        current = [];
        chars = 0;
      }
      current.push(text);
      chars += add;
    });
    if (current.length) groups.push(current);
    return groups;
  };

  // A failed group comes back as nulls with partialFailure set; only all groups failing throws.
  ROOT.runEngineGroups = async function runEngineGroups(groups, runGroup, concurrency = 1) {
    const limit = Math.max(1, Math.min(Math.floor(concurrency) || 1, groups.length || 1));
    if (limit <= 1) {
      const output = [];
      let failed = 0;
      let lastError = null;
      for (const group of groups) {
        try {
          const translated = await runGroup(group);
          for (let i = 0; i < group.length; i += 1) {
            output.push(Array.isArray(translated) && translated[i] ? translated[i] : null);
          }
        } catch (error) {
          failed += 1;
          lastError = error;
          for (let i = 0; i < group.length; i += 1) output.push(null);
        }
      }
      if (failed && failed === groups.length) throw lastError;
      if (failed) output.partialFailure = true;
      return output;
    }
    const results = new Array(groups.length);
    let cursor = 0;
    const workers = Array.from({ length: limit }, async () => {
      while (true) {
        const index = cursor;
        cursor += 1;
        if (index >= groups.length) break;
        try {
          results[index] = { ok: true, translated: await runGroup(groups[index], index) };
        } catch (error) {
          results[index] = { ok: false, error };
        }
      }
    });
    await Promise.all(workers);
    const output = [];
    let failed = 0;
    let lastError = null;
    groups.forEach((group, index) => {
      const result = results[index];
      if (result && result.ok) {
        for (let i = 0; i < group.length; i += 1) {
          output.push(Array.isArray(result.translated) && result.translated[i] ? result.translated[i] : null);
        }
        return;
      }
      failed += 1;
      lastError = result ? result.error : lastError;
      for (let i = 0; i < group.length; i += 1) output.push(null);
    });
    if (failed && failed === groups.length) throw lastError;
    if (failed) output.partialFailure = true;
    return output;
  };

  ROOT.fromSettledResults = function fromSettledResults(settled) {
    const output = settled.map((result) => (result.status === "fulfilled" ? result.value || null : null));
    const rejected = settled.filter((result) => result.status === "rejected");
    if (rejected.length && rejected.length === settled.length) throw rejected[0].reason;
    if (rejected.length) output.partialFailure = true;
    return output;
  };

  ROOT.RateGovernor = RateGovernor;
  ROOT.SchedulePriority = { CAPTION_URGENT: 110, CAPTION: 100, VISIBLE: 20, NEAR: 10, DEFAULT: 0 };
})();
