import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const source = readFileSync(resolve(process.cwd(), "translation/engines/throttle.js"), "utf8");

function loadRoot() {
  window.BTE = {};
  new Function("window", source)(window);
  return window.BTE;
}

afterEach(() => {
  delete window.BTE;
});

describe("RateGovernor scheduling", () => {
  it("parses Retry-After seconds and HTTP dates", () => {
    const ROOT = loadRoot();
    expect(ROOT.parseRetryAfterMs("2")).toBe(2000);
    expect(ROOT.parseRetryAfterMs("0.5")).toBe(500);
    expect(ROOT.parseRetryAfterMs("")).toBe(0);
    const future = new Date(Date.now() + 5000).toUTCString();
    const ms = ROOT.parseRetryAfterMs(future);
    expect(ms).toBeGreaterThan(3500);
    expect(ms).toBeLessThanOrEqual(5500);
  });

  it("reduces concurrency on failures even with a fixed base cap and recovers on success", () => {
    const ROOT = loadRoot();
    const engine = {
      baseIntervalMs: 100,
      minIntervalMs: 100,
      maxIntervalMs: 1000,
      consecutiveFailures: 0,
      baseMaxConcurrent: 4,
    };
    expect(ROOT.RateGovernor.maxConcurrent(engine)).toBe(4);
    const before = Date.now();
    ROOT.RateGovernor.rateLimited(engine, 250);
    expect(engine.consecutiveFailures).toBe(1);
    expect(engine.minIntervalMs).toBe(200);
    expect(engine.retryAfterUntil).toBeGreaterThanOrEqual(before + 230);
    expect(ROOT.RateGovernor.maxConcurrent(engine)).toBe(1);
    ROOT.RateGovernor.success(engine);
    expect(engine.consecutiveFailures).toBe(0);
    expect(ROOT.RateGovernor.maxConcurrent(engine)).toBe(4);
    expect(engine.minIntervalMs).toBeLessThan(200);
  });

  it("waits until Retry-After expires before starting the next request", async () => {
    const ROOT = loadRoot();
    const engine = {
      baseIntervalMs: 10,
      minIntervalMs: 10,
      maxIntervalMs: 1000,
      consecutiveFailures: 0,
      baseMaxConcurrent: 4,
      lastRequestAt: 0,
      retryAfterUntil: Date.now() + 60,
    };
    const started = Date.now();
    await ROOT.RateGovernor.schedule(engine, async () => "ok", 0);
    expect(Date.now() - started).toBeGreaterThanOrEqual(50);
  });

  it("spaces request starts and caps in-flight requests for non-caption work", async () => {
    const ROOT = loadRoot();
    const engine = {
      baseIntervalMs: 30,
      minIntervalMs: 30,
      maxIntervalMs: 500,
      consecutiveFailures: 0,
      baseMaxConcurrent: 3,
      lastRequestAt: 0,
    };
    const starts = [];
    let active = 0;
    let maxActive = 0;
    const task = async () => {
      starts.push(Date.now());
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 60));
      active -= 1;
      return true;
    };
    await Promise.all([1, 2, 3, 4].map(() => ROOT.RateGovernor.schedule(engine, task, 0)));
    expect(starts).toHaveLength(4);
    expect(maxActive).toBeLessThanOrEqual(2);
    for (let i = 1; i < starts.length; i += 1) {
      expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(24);
    }
  });
});

describe("Engine grouping helpers", () => {
  it("builds groups using the supplied measurement and limits", () => {
    const ROOT = loadRoot();
    const groups = ROOT.buildTextGroups(
      ["aaaa", "bbbb", "cccc", "dddd"],
      { maxItems: 2, maxChars: 12 },
      (text) => text.length + 2
    );
    expect(groups).toEqual([
      ["aaaa", "bbbb"],
      ["cccc", "dddd"],
    ]);
    expect(ROOT.buildTextGroups(["abcdefghijkl"], { maxItems: 5, maxChars: 5 }, (t) => t.length)).toEqual([
      ["abcdefghijkl"],
    ]);
  });

  it("runs engine groups concurrently while preserving output order", async () => {
    const ROOT = loadRoot();
    let active = 0;
    let maxActive = 0;
    const output = await ROOT.runEngineGroups(
      [[1, 2], [3], [4, 5]],
      async (group) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 20));
        active -= 1;
        return group.map((value) => `t${value}`);
      },
      2
    );
    expect(output).toEqual(["t1", "t2", "t3", "t4", "t5"]);
    expect(maxActive).toBe(2);
  });

  it("marks partial failures and throws when all groups fail", async () => {
    const ROOT = loadRoot();
    const partial = await ROOT.runEngineGroups(
      [[1], [2]],
      async (group) => {
        if (group[0] === 1) throw new Error("boom");
        return ["ok"];
      },
      2
    );
    expect(partial[0]).toBeNull();
    expect(partial[1]).toBe("ok");
    expect(partial.partialFailure).toBe(true);
    await expect(
      ROOT.runEngineGroups([["a"], ["b"]], async () => {
        throw new Error("all fail");
      }, 2)
    ).rejects.toThrow("all fail");
  });

  it("packs groups first-fit while restoring original output order", async () => {
    const ROOT = loadRoot();
    const groups = ROOT.buildTextGroups(
      ["aaaaaa", "bbbbbb", "cccc", "dddd"],
      { maxItems: 10, maxChars: 10 },
      (text) => text.length
    );
    expect(groups).toEqual([
      ["aaaaaa", "cccc"],
      ["bbbbbb", "dddd"],
    ]);
    const output = await ROOT.runEngineGroups(
      groups,
      async (group) => group.map((text) => text.toUpperCase()),
      2
    );
    expect(output).toEqual(["AAAAAA", "BBBBBB", "CCCC", "DDDD"]);
  });

  it("propagates partial failures from groups that return partial output", async () => {
    const ROOT = loadRoot();
    const output = await ROOT.runEngineGroups(
      [["a"], ["b"]],
      async (group) => {
        const values = [group[0].toUpperCase()];
        if (group[0] === "a") values.partialFailure = true;
        return values;
      },
      2
    );
    expect(Array.from(output)).toEqual(["A", "B"]);
    expect(output.partialFailure).toBe(true);
  });

  it("splits only groups rejected as too large and preserves order", async () => {
    const ROOT = loadRoot();
    expect(ROOT.isBatchTooLargeError({ status: 413, message: "payload" })).toBe(true);
    expect(ROOT.isBatchTooLargeError({ status: 400, message: "The request is too large." })).toBe(true);
    expect(ROOT.isBatchTooLargeError({ status: 429, message: "too many requests" })).toBe(false);
    expect(ROOT.isBatchTooLargeError({ status: 400, message: "invalid token" })).toBe(false);

    const calls = [];
    const output = await ROOT.runGroupWithSizeSplit([1, 2, 3, 4], async (group) => {
      calls.push(group.slice());
      if (group.length > 1) throw Object.assign(new Error("The request is too large."), { status: 400 });
      return [group[0] * 10];
    });
    expect(output).toEqual([10, 20, 30, 40]);
    expect(calls).toEqual([[1, 2, 3, 4], [1, 2], [1], [2], [3, 4], [3], [4]]);

    const failedCalls = [];
    await expect(
      ROOT.runGroupWithSizeSplit([1, 2], async (group) => {
        failedCalls.push(group.slice());
        throw Object.assign(new Error("server error"), { status: 500 });
      })
    ).rejects.toMatchObject({ status: 500 });
    expect(failedCalls).toEqual([[1, 2]]);

    const partial = await ROOT.runGroupWithSizeSplit([1, 2], async (group) => {
      if (group.length > 1) throw Object.assign(new Error("too large"), { status: 413 });
      if (group[0] === 1) return [10];
      throw Object.assign(new Error("server error"), { status: 500 });
    });
    expect(Array.from(partial)).toEqual([10, null]);
    expect(partial.partialFailure).toBe(true);
  });

  it("preempts a sleeping lower-priority task when a higher-priority task arrives", async () => {
    const ROOT = loadRoot();
    const engine = {
      baseIntervalMs: 70,
      minIntervalMs: 70,
      maxIntervalMs: 1000,
      consecutiveFailures: 0,
      baseMaxConcurrent: 4,
      lastRequestAt: 0,
    };
    const started = [];
    const first = ROOT.RateGovernor.schedule(engine, async () => {
      started.push("first");
    }, 0);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const low = ROOT.RateGovernor.schedule(engine, async () => {
      started.push("low");
    }, 0);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const high = ROOT.RateGovernor.schedule(engine, async () => {
      started.push("high");
    }, 100);
    await Promise.all([first, low, high]);
    expect(started.slice(0, 2)).toEqual(["first", "high"]);
  });

  it("recomputes Retry-After when it is extended during a sleeping pump", async () => {
    const ROOT = loadRoot();
    const engine = {
      baseIntervalMs: 50,
      minIntervalMs: 50,
      maxIntervalMs: 1000,
      consecutiveFailures: 0,
      baseMaxConcurrent: 4,
      lastRequestAt: 0,
    };
    await ROOT.RateGovernor.schedule(engine, async () => {}, 0);
    let startedAt = 0;
    const task = ROOT.RateGovernor.schedule(engine, async () => {
      startedAt = Date.now();
    }, 0);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const extendedAt = Date.now();
    ROOT.RateGovernor.rateLimited(engine, 80);
    await task;
    expect(startedAt - extendedAt).toBeGreaterThanOrEqual(60);
  });
});
