(function () {
  const ROOT = (window.BTE = window.BTE || {});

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
      if (engine._pqWakeResolve) engine._pqWakeResolve();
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

    _waitForPump(engine, ms) {
      return new Promise((resolve) => {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          if (engine._pqWakeResolve === wake) engine._pqWakeResolve = null;
          resolve();
        };
        const wake = () => finish();
        const timer = setTimeout(finish, ms);
        engine._pqWakeResolve = wake;
      });
    },

    _pump(engine) {
      if (engine._pqPumping) {
        engine._pqWake = true;
        if (engine._pqWakeResolve) engine._pqWakeResolve();
        return;
      }
      engine._pqPumping = true;
      Promise.resolve()
        .then(async () => {
          const queue = engine._pq;
          while (queue && queue.length) {
            engine._pqWake = false;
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

            const now = Date.now();
            const elapsed = now - (engine.lastRequestAt || 0);
            let waitMs = Math.max(0, (engine.minIntervalMs || 0) - elapsed);
            if (waitMs > 0) waitMs += this.jitter(engine) || 0;
            const retryWait = (engine.retryAfterUntil || 0) - Date.now();
            if (retryWait > waitMs) waitMs = retryWait;
            if (waitMs > 0) {
              await this._waitForPump(engine, Math.max(1, Math.ceil(waitMs)));
              continue;
            }

            const item = queue.splice(best, 1)[0];
            engine.lastRequestAt = Date.now();
            engine._pqInFlight = (engine._pqInFlight || 0) + 1;
            Promise.resolve()
              .then(() => item.task())
              .then(
                (value) => {
                  item.resolve(value);
                  engine._pqInFlight -= 1;
                  this._pump(engine);
                },
                (error) => {
                  item.reject(error);
                  engine._pqInFlight -= 1;
                  this._pump(engine);
                }
              );
          }
        })
        .catch((error) => {
          while (engine._pq && engine._pq.length) {
            const item = engine._pq.shift();
            try {
              item.reject(error);
            } catch (_rejectError) {
            }
          }
        })
        .finally(() => {
          engine._pqPumping = false;
          if (engine._pqWake && engine._pq && engine._pq.length) {
            engine._pqWake = false;
            queueMicrotask(() => this._pump(engine));
          }
        });
    },
  };

  ROOT.parseRetryAfterMs = parseRetryAfterMs;

  ROOT.isBatchTooLargeError = function isBatchTooLargeError(error) {
    if (!error) return false;
    if (error.tooLong || error.tooLarge || error.reason === "batch-too-large") return true;
    const status = Number(error.status) || 0;
    if (status === 413) return true;
    if (status !== 400) return false;
    const message = [
      error.message,
      error.code,
      error.payload && error.payload.error && error.payload.error.code,
      error.payload && error.payload.error && error.payload.error.message,
    ]
      .filter(Boolean)
      .join(" ");
    return /too (large|long)|(request|payload|body).*(size|length).*(exceed|limit|large)|maximum.*(size|length|characters)/i.test(
      message
    );
  };

  ROOT.buildPackedGroups = function buildPackedGroups(entries, limits, measure) {
    const maxItems = limits && limits.maxItems > 0 ? limits.maxItems : 25;
    const maxChars = limits && limits.maxChars > 0 ? limits.maxChars : 4000;
    const bins = [];
    (Array.isArray(entries) ? entries : []).forEach((entry, index) => {
      const add = typeof measure === "function" ? measure(entry, index) : String(entry || "").length;
      let target = null;
      for (let i = 0; i < bins.length; i += 1) {
        const bin = bins[i];
        if (bin.entries.length < maxItems && bin.chars + add <= maxChars) {
          target = bin;
          break;
        }
      }
      if (!target) {
        target = { entries: [], chars: 0 };
        bins.push(target);
      }
      target.entries.push(entry);
      target.chars += add;
    });
    return bins.map((bin) => bin.entries);
  };

  ROOT.buildTextGroups = function buildTextGroups(texts, limits, measure) {
    const indexed = (Array.isArray(texts) ? texts : []).map((text, index) => ({ text, index }));
    const packed = ROOT.buildPackedGroups(indexed, limits, (entry) =>
      typeof measure === "function" ? measure(entry.text) : String(entry.text || "").length
    );
    return packed.map((entries) => {
      const group = entries.map((entry) => entry.text);
      Object.defineProperty(group, "__bteIndices", {
        value: entries.map((entry) => entry.index),
        enumerable: false,
      });
      return group;
    });
  };

  ROOT.runGroupWithSizeSplit = async function runGroupWithSizeSplit(group, runGroup, maxDepth = 10) {
    const run = async (part, depth) => {
      try {
        return await runGroup(part);
      } catch (error) {
        if (part.length > 1 && depth < maxDepth && ROOT.isBatchTooLargeError(error)) {
          const middle = Math.ceil(part.length / 2);
          const leftSlice = part.slice(0, middle);
          const rightSlice = part.slice(middle);
          let left;
          let right;
          try {
            left = { values: await run(leftSlice, depth + 1), failed: false, error: null };
          } catch (leftError) {
            left = { values: new Array(leftSlice.length).fill(null), failed: true, error: leftError };
          }
          try {
            right = { values: await run(rightSlice, depth + 1), failed: false, error: null };
          } catch (rightError) {
            right = { values: new Array(rightSlice.length).fill(null), failed: true, error: rightError };
          }
          if (left.failed && right.failed) throw left.error || right.error;
          const combined = left.values.concat(right.values);
          if (left.failed || right.failed) combined.partialFailure = true;
          return combined;
        }
        throw error;
      }
    };
    return run(group, 0);
  };

  // A failed group comes back as nulls with partialFailure set; only all groups failing throws.
  ROOT.runEngineGroups = async function runEngineGroups(groups, runGroup, concurrency = 1) {
    const limit = Math.max(1, Math.min(Math.floor(concurrency) || 1, groups.length || 1));
    const hasGroupIndices =
      groups.length > 0 && groups.every((group) => Array.isArray(group && group.__bteIndices));
    const total = groups.reduce((sum, group) => sum + group.length, 0);
    const output = hasGroupIndices ? new Array(total) : [];
    const assignGroup = (group, translated) => {
      const values = Array.isArray(translated) ? translated : null;
      if (hasGroupIndices) {
        const indices = group.__bteIndices;
        for (let i = 0; i < group.length; i += 1) {
          const target = indices[i];
          if (Number.isInteger(target) && target >= 0) {
            output[target] = values && values[i] ? values[i] : null;
          }
        }
        return;
      }
      for (let i = 0; i < group.length; i += 1) {
        output.push(values && values[i] ? values[i] : null);
      }
    };
    if (limit <= 1) {
      let failed = 0;
      let partial = false;
      let lastError = null;
      for (const group of groups) {
        try {
          const translated = await runGroup(group);
          assignGroup(group, translated);
          if (translated && translated.partialFailure) partial = true;
        } catch (error) {
          failed += 1;
          lastError = error;
          assignGroup(group, null);
        }
      }
      if (failed && failed === groups.length) throw lastError;
      if (failed || partial) output.partialFailure = true;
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
    let failed = 0;
    let partial = false;
    let lastError = null;
    groups.forEach((group, index) => {
      const result = results[index];
      if (result && result.ok) {
        assignGroup(group, result.translated);
        if (result.translated && result.translated.partialFailure) partial = true;
        return;
      }
      failed += 1;
      lastError = result ? result.error : lastError;
      assignGroup(group, null);
    });
    if (failed && failed === groups.length) throw lastError;
    if (failed || partial) output.partialFailure = true;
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
