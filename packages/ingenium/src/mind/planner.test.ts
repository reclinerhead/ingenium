import { describe, expect, it } from "vitest";
import { RECLUSE_MIND } from "../archetypes/recluse.ts";
import { initialBands } from "../brain/bands.ts";
import { INITIAL_BRAIN_STATE } from "../brain/state.ts";
import type { Habit } from "../habits/observer.ts";
import { streams } from "../rng.ts";
import { TOOL_IDS } from "../tools/catalog.ts";
import { type Briefing, brief } from "./briefing.ts";
import { shapePlan, validatePlan } from "./plan.ts";
import { TOOL_WINDOWS, stubPlanner } from "./planner.ts";

const habit = (tool: Habit["tool"], slot: number, id = "h1"): Habit => ({
  id,
  tool,
  context: { slot, previous_tool: null, mood_band: "neutral" },
  mechanism: "reinforcement",
  strength: 0.5,
  band: "settled",
  formedDay: 1,
  formedEvent: 1,
});

const briefing = (overrides: Partial<Briefing> = {}): Briefing =>
  brief({
    day: 1,
    weekday: "Mon",
    state: INITIAL_BRAIN_STATE,
    bands: initialBands(INITIAL_BRAIN_STATE),
    habits: [],
    carried: [],
    yesterday: undefined,
    ...overrides,
  });

describe("stubPlanner", () => {
  it("always produces a plan that validates, across seeds, days, habits, and carried intentions", () => {
    let checked = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const rng = streams(seed).get("plan");
      for (let day = 1; day <= 5; day++) {
        const b = briefing({
          day,
          habits: day % 2 ? [habit("sleep", 0), habit("pursue_hobby", 4, "h2")] : [],
          carried: day % 3 ? [{ tool: "listen_to_music", priority: 2, carried: 1 }] : [],
        });
        const v = validatePlan(stubPlanner(b, RECLUSE_MIND, rng));
        if (!v.ok) throw new Error(v.errors.join("; "));
        checked++;
      }
    }
    expect(checked).toBe(300);
  });

  it("is deterministic for a seed", () => {
    const a = stubPlanner(briefing(), RECLUSE_MIND, streams(7).get("plan"));
    const b = stubPlanner(briefing(), RECLUSE_MIND, streams(7).get("plan"));
    expect(a).toEqual(b);
    const c = stubPlanner(briefing(), RECLUSE_MIND, streams(8).get("plan"));
    expect(c).not.toEqual(a);
  });

  it("plans density intentions, none of them sleep, each tool at most once", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const v = validatePlan(stubPlanner(briefing(), RECLUSE_MIND, streams(seed).get("plan")));
      if (!v.ok) throw new Error("invalid");
      const plan = shapePlan(v.plan, RECLUSE_MIND);
      expect(plan.intentions).toHaveLength(RECLUSE_MIND.density);
      expect(plan.intentions.some((i) => i.tool === "sleep")).toBe(false);
      expect(new Set(plan.intentions.map((i) => i.tool)).size).toBe(plan.intentions.length);
      for (const i of plan.intentions) {
        expect(TOOL_WINDOWS[i.tool].some((w) => w.from <= i.from && i.to <= w.to)).toBe(true);
      }
    }
  });

  it("places habits first: no intention window includes a habit's slot when another window is open", () => {
    // With four intentions a day drawn from ten tools, a late draw can find
    // every window of its tool already taken (exercise and washing up share
    // 06:00–10:00 with these two habits, and their other window is an hour
    // everything else wants). The planner then falls back to a taken window
    // rather than plan nothing, so the rule is held as stated: an intention
    // sits on a habit's slot only when its tool had no window left open.
    const habitSlots = [3, 4];
    let onHabit = 0;
    let total = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const b = briefing({ habits: [habit("pursue_hobby", 4), habit("eat", 3, "h2")] });
      const v = validatePlan(stubPlanner(b, RECLUSE_MIND, streams(seed).get("plan")));
      if (!v.ok) throw new Error("invalid");
      for (const i of v.plan.intentions) {
        total++;
        if (!habitSlots.some((s) => i.from <= s && s <= i.to)) continue;
        onHabit++;
        // Everything claimed apart from this intention: the habits' slots
        // and the other intentions' windows.
        const taken = new Set(habitSlots);
        for (const o of v.plan.intentions) if (o !== i) for (let s = o.from; s <= o.to; s++) taken.add(s);
        for (const w of TOOL_WINDOWS[i.tool]) {
          for (let s = w.from; s <= w.to; s++) expect(taken.has(s)).toBe(true);
        }
      }
    }
    // The fallback is the exception: 4 of these 80 intentions.
    expect(total).toBe(80);
    expect(onHabit).toBeLessThanOrEqual(4);
  });

  it("gives the five quiet tools the windows they suit (#22)", () => {
    expect(TOOL_WINDOWS.read).toEqual([
      { from: 6, to: 8 }, // afternoon
      { from: 9, to: 11 }, // evening
    ]);
    expect(TOOL_WINDOWS.watch_tv).toEqual([
      { from: 9, to: 11 }, // evening
      { from: 7, to: 8 }, // afternoon
    ]);
    expect(TOOL_WINDOWS.exercise).toEqual([
      { from: 3, to: 4 }, // early
      { from: 8, to: 9 }, // late afternoon
    ]);
    expect(TOOL_WINDOWS.wash_up).toEqual([
      { from: 3, to: 4 }, // morning
      { from: 10, to: 11 }, // late evening
    ]);
    expect(TOOL_WINDOWS.look_out_window).toEqual([
      { from: 5, to: 6 }, // late morning
      { from: 8, to: 9 }, // late afternoon
    ]);
  });

  it("has well-formed windows for every tool in the catalog, and only sleep has none", () => {
    expect(Object.keys(TOOL_WINDOWS).sort()).toEqual([...TOOL_IDS].sort());
    for (const id of TOOL_IDS) {
      expect(TOOL_WINDOWS[id].length === 0).toBe(id === "sleep");
      for (const w of TOOL_WINDOWS[id]) {
        expect(Number.isInteger(w.from) && Number.isInteger(w.to)).toBe(true);
        expect(0 <= w.from && w.from <= w.to && w.to <= 11).toBe(true);
      }
    }
  });

  it("draws from the whole catalog: across seeds every tool but sleep gets planned", () => {
    const planned = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const v = validatePlan(stubPlanner(briefing(), RECLUSE_MIND, streams(seed).get("plan")));
      if (!v.ok) throw new Error(v.errors.join("; "));
      for (const i of v.plan.intentions) planned.add(i.tool);
    }
    expect([...planned].sort()).toEqual(TOOL_IDS.filter((id) => id !== "sleep").sort());
  });

  it("keeps a carried intention at its priority", () => {
    const b = briefing({ carried: [{ tool: "reflect", priority: 3, carried: 1 }] });
    const v = validatePlan(stubPlanner(b, RECLUSE_MIND, streams(3).get("plan")));
    if (!v.ok) throw new Error("invalid");
    expect(v.plan.intentions.find((i) => i.tool === "reflect")?.priority).toBe(3);
  });

  it("honours its own policies: never intends an avoided tool, and clips windows to a not-before", () => {
    const weights = {
      ...RECLUSE_MIND,
      tendencies: [
        { policy: { kind: "avoid" as const, tool: "reflect" as const }, chance: 1 },
        { policy: { kind: "not_before" as const, tool: "pursue_hobby" as const, slot: 6 }, chance: 1 },
      ],
    };
    for (let seed = 1; seed <= 30; seed++) {
      const b = briefing({ carried: [{ tool: "reflect", priority: 3, carried: 1 }] });
      const v = validatePlan(stubPlanner(b, weights, streams(seed).get("plan")));
      if (!v.ok) throw new Error("invalid");
      expect(v.plan.intentions.some((i) => i.tool === "reflect")).toBe(false);
      for (const i of v.plan.intentions) if (i.tool === "pursue_hobby") expect(i.from).toBeGreaterThanOrEqual(6);
    }
  });

  it("includes each policy tendency by its own chance", () => {
    let notBefore = 0;
    let atMost = 0;
    const n = 200;
    for (let seed = 1; seed <= n; seed++) {
      const v = validatePlan(stubPlanner(briefing(), RECLUSE_MIND, streams(seed).get("plan")));
      if (!v.ok) throw new Error("invalid");
      if (v.plan.policies.some((p) => p.kind === "not_before")) notBefore++;
      if (v.plan.policies.some((p) => p.kind === "at_most")) atMost++;
    }
    expect(notBefore / n).toBeGreaterThan(0.8);
    expect(atMost / n).toBeGreaterThan(0.55);
    expect(atMost / n).toBeLessThan(0.85);
  });
});
