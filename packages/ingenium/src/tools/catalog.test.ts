import { describe, expect, it } from "vitest";
import { type BrainState } from "../brain/state.ts";
import { GOOD_OUTCOME, STRONG_OUTCOME, outcomeOf } from "../habits/observer.ts";
import { TOOLS, TOOL_IDS, applyTool, availableTools, bestToolFor, isAvailable } from "./catalog.ts";

const calm: BrainState = {
  needs: { hunger: 0.3, fatigue: 0.3, boredom: 0.3, loneliness: 0.3 },
  mood: 0,
  arousal: 0.3,
  willpower: 0.5,
};
const at = (overrides: Partial<BrainState["needs"]>, rest: Partial<Omit<BrainState, "needs">> = {}): BrainState => ({
  ...calm,
  ...rest,
  needs: { ...calm.needs, ...overrides },
});

describe("the catalog", () => {
  it("has exactly the M0 tools, tagged by the urges they satisfy", () => {
    // Appended, never inserted: the first six keep their catalog order.
    expect(TOOL_IDS).toEqual([
      "eat",
      "sleep",
      "listen_to_music",
      "pursue_hobby",
      "reflect",
      "take_a_walk",
      "read",
      "watch_tv",
      "exercise",
      "wash_up",
      "look_out_window",
    ]);
    expect(Object.keys(TOOLS)).toEqual([...TOOL_IDS]);
    for (const id of TOOL_IDS) expect(TOOLS[id].id).toBe(id);
    expect(Object.keys(TOOLS.eat.satisfies)).toEqual(["consume"]);
    expect(Object.keys(TOOLS.sleep.satisfies)).toEqual(["rest"]);
    expect(Object.keys(TOOLS.listen_to_music.satisfies).sort()).toEqual(["rest", "withdraw"]);
    expect(Object.keys(TOOLS.pursue_hobby.satisfies).sort()).toEqual(["express", "fix"]);
    expect(Object.keys(TOOLS.reflect.satisfies)).toEqual(["withdraw"]);
    expect(Object.keys(TOOLS.take_a_walk.satisfies)).toEqual(["express"]);
  });

  it("answers each urge with its best available tool, and approach with nothing", () => {
    expect(bestToolFor("consume", calm)?.id).toBe("eat");
    expect(bestToolFor("rest", calm)?.id).toBe("sleep");
    expect(bestToolFor("express", calm)?.id).toBe("pursue_hobby");
    expect(bestToolFor("fix", calm)?.id).toBe("pursue_hobby");
    expect(bestToolFor("approach", calm)).toBeUndefined();
    expect(bestToolFor("flee", calm)).toBeUndefined();
  });

  it("gates reflect on being unsettled, so calm withdraw goes to music", () => {
    expect(isAvailable(TOOLS.reflect, calm)).toBe(false);
    expect(bestToolFor("withdraw", calm)?.id).toBe("listen_to_music");
    expect(bestToolFor("withdraw", at({}, { arousal: 0.5 }))?.id).toBe("reflect");
    expect(bestToolFor("withdraw", at({}, { mood: -0.25 }))?.id).toBe("reflect");
  });

  it("takes the hobby away when exhausted", () => {
    expect(isAvailable(TOOLS.pursue_hobby, at({ fatigue: 0.84 }))).toBe(true);
    expect(isAvailable(TOOLS.pursue_hobby, at({ fatigue: 0.85 }))).toBe(false);
    // Too tired to tinker and still bored, he watches television (#22).
    expect(bestToolFor("express", at({ fatigue: 0.9 }))?.id).toBe("watch_tv");
    expect(bestToolFor("fix", at({ fatigue: 0.9 }))).toBeUndefined();
    expect(availableTools(at({ fatigue: 0.9 })).map((t) => t.id)).toEqual([
      "eat",
      "sleep",
      "listen_to_music",
      "watch_tv",
      "wash_up",
      "look_out_window",
    ]);
  });
});

describe("applyTool", () => {
  it("records the realized changes, zeros omitted, and leaves the input alone", () => {
    const { state, changes } = applyTool(at({ hunger: 0.8 }), TOOLS.eat);
    expect(changes).toEqual({ hunger: -0.5, boredom: -0.05, mood: 0.08 });
    expect(state.needs.hunger).toBeCloseTo(0.3);
    expect(state.needs.loneliness).toBe(0.3);
    expect(calm.needs.hunger).toBe(0.3);
  });

  it("satisfies less when the need is small: eating when not hungry", () => {
    const { changes } = applyTool(at({ hunger: 0.1 }), TOOLS.eat);
    expect(changes.hunger).toBe(-0.1);
    expect(changes.mood).toBeCloseTo(0.01);
  });

  it("clamps and reports what actually moved, not what was asked", () => {
    const { state, changes } = applyTool(at({ fatigue: 0.05 }), TOOLS.sleep);
    expect(state.needs.fatigue).toBe(0);
    expect(changes.fatigue).toBe(-0.05);
    const full = applyTool(at({}, { willpower: 1 }), TOOLS.sleep);
    expect(full.changes.willpower).toBeUndefined();
  });

  it("lets reflect settle a bad mood without lifting a good one", () => {
    expect(applyTool(at({}, { mood: -0.5, arousal: 0.6 }), TOOLS.reflect).changes.mood).toBe(0.1);
    expect(applyTool(at({}, { mood: -0.04, arousal: 0.6 }), TOOLS.reflect).changes.mood).toBe(0.04);
    expect(applyTool(at({}, { mood: 0.5, arousal: 0.6 }), TOOLS.reflect).changes.mood).toBeUndefined();
  });

  it("has every tool move at least one level from a middling state", () => {
    for (const id of TOOL_IDS) {
      expect(Object.keys(applyTool(calm, TOOLS[id]).changes).length).toBeGreaterThan(0);
    }
  });
});

/**
 * The walk's outcome (habits/observer.ts `outcomeOf`: mood brought plus a
 * quarter of the need relieved), by how shut in he has been. Boredom 0.3
 * and fatigue 0.3 throughout; loneliness is what moves it.
 *
 * | loneliness | boredom | shutIn | mood  | relief      | outcome |
 * |------------|---------|--------|-------|-------------|---------|
 * | 0.1        | 0.05    | 0      | 0.10  | 0.05 + 0.10 | 0.14    |
 * | 0.6        | 0.3     | 0.33   | 0.18  | 0.30 + 0.15 | 0.30    |
 * | 0.82       | 0.3     | 0.70   | 0.275 | 0.30 + 0.15 | 0.39    |
 * | 0.85       | 0.3     | 0.75   | 0.29  | 0.30 + 0.15 | 0.40    |
 * | 0.86       | 0.3     | 0.77   | 0.29  | 0.30 + 0.15 | 0.404   |
 * | 1.0        | 0.1     | 1      | 0.35  | 0.10 + 0.15 | 0.41    |
 *
 * The accident threshold (`STRONG_OUTCOME`) is 0.4, so the walk reaches it
 * only once loneliness is past about 0.85: a week indoors, not a day. The
 * 0.85 row lands on the threshold exactly in arithmetic and a hair under it
 * in floating point, so the tests probe either side of the edge, not the
 * edge itself.
 */
describe("take_a_walk", () => {
  const walk = (loneliness: number, boredom: number) =>
    outcomeOf(applyTool(at({ loneliness, boredom, fatigue: 0.3 }), TOOLS.take_a_walk).changes);

  it("never wins express while the hobby is available", () => {
    for (const fatigue of [0, 0.3, 0.6, 0.69]) {
      expect(bestToolFor("express", at({ fatigue }))?.id).toBe("pursue_hobby");
    }
    expect(isAvailable(TOOLS.take_a_walk, at({ fatigue: 0.7 }))).toBe(false);
  });

  it("is an ordinary good outcome on an ordinary day", () => {
    expect(walk(0.1, 0.05)).toBeGreaterThanOrEqual(GOOD_OUTCOME);
    expect(walk(0.6, 0.3)).toBeLessThan(STRONG_OUTCOME);
  });

  it("reaches the accident threshold only when he has been shut in", () => {
    expect(walk(0.82, 0.3)).toBeLessThan(STRONG_OUTCOME);
    expect(walk(0.86, 0.3)).toBeGreaterThanOrEqual(STRONG_OUTCOME);
    // Maxed loneliness carries it over even with little boredom to relieve.
    expect(walk(1.0, 0.1)).toBeGreaterThanOrEqual(STRONG_OUTCOME);
  });

  it("is self-limiting: the walk that lands takes loneliness down for the next one", () => {
    const first = applyTool(at({ loneliness: 0.9, boredom: 0.3 }), TOOLS.take_a_walk);
    const second = outcomeOf(applyTool(first.state, TOOLS.take_a_walk).changes);
    expect(outcomeOf(first.changes)).toBeGreaterThanOrEqual(STRONG_OUTCOME);
    expect(second).toBeLessThan(STRONG_OUTCOME);
  });
});

/**
 * The five quiet tools (#22): `read`, `watch_tv`, `exercise`, `wash_up`,
 * `look_out_window`. Like the walk they stay off the urge path, so the
 * tests below hold the urge rule's answers where they were across the whole
 * fatigue range, with one deliberate exception for television.
 *
 * Their outcomes (`outcomeOf`: mood brought plus a quarter of the need
 * relieved), from a state with enough boredom and fatigue to relieve:
 *
 * | tool              | mood | relief      | outcome | reads as        |
 * |-------------------|------|-------------|---------|-----------------|
 * | `read`            | 0.10 | 0.20        | 0.15    | good            |
 * | `watch_tv`        | 0.05 | 0.15 + 0.03 | 0.095   | just under good |
 * | `exercise`        | 0.15 | 0.20        | 0.20    | good            |
 * | `wash_up`         | 0.08 | 0.03        | 0.0875  | just under good |
 * | `look_out_window` | 0.03 | 0.10        | 0.055   | poor            |
 */
describe("the five quiet tools", () => {
  const QUIET = ["read", "watch_tv", "exercise", "wash_up", "look_out_window"] as const;
  const FATIGUES = [0, 0.3, 0.59, 0.6, 0.69, 0.7, 0.79, 0.8, 0.84, 0.85, 0.9, 1];
  const unsettled = [{ arousal: 0.5 }, { mood: -0.25 }, { arousal: 0.9, mood: -0.8 }];

  it("are tagged with exactly the urges the issue gives them", () => {
    expect(TOOLS.read.satisfies).toEqual({ withdraw: 0.5, express: 0.3 });
    expect(TOOLS.watch_tv.satisfies).toEqual({ rest: 0.3, express: 0.3 });
    expect(TOOLS.exercise.satisfies).toEqual({ express: 0.4, fix: 0.4 });
    expect(TOOLS.wash_up.satisfies).toEqual({ withdraw: 0.4, rest: 0.2 });
    expect(TOOLS.look_out_window.satisfies).toEqual({ withdraw: 0.3, express: 0.2 });
  });

  it("gates reading at fatigue 0.8 and exercise at 0.6, and nothing else", () => {
    expect(isAvailable(TOOLS.read, at({ fatigue: 0.79 }))).toBe(true);
    expect(isAvailable(TOOLS.read, at({ fatigue: 0.8 }))).toBe(false);
    expect(isAvailable(TOOLS.exercise, at({ fatigue: 0.59 }))).toBe(true);
    expect(isAvailable(TOOLS.exercise, at({ fatigue: 0.6 }))).toBe(false);
    // The other three ask nothing of him: worn out, wound up, or miserable.
    const worst = at({ hunger: 1, fatigue: 1, boredom: 1, loneliness: 1 }, { mood: -1, arousal: 1, willpower: 0 });
    for (const id of ["watch_tv", "wash_up", "look_out_window"] as const) {
      expect(TOOLS[id].available).toBeUndefined();
      expect(isAvailable(TOOLS[id], worst)).toBe(true);
    }
  });

  it("have the effects the issue gives them, per slot", () => {
    // Middling on every level, so nothing clamps.
    const mid = at({ hunger: 0.5, fatigue: 0.5, boredom: 0.5, loneliness: 0.5 }, { mood: 0, arousal: 0.5 });
    expect(applyTool(mid, TOOLS.read).changes).toEqual({ boredom: -0.2, mood: 0.1, arousal: -0.1 });
    expect(applyTool(mid, TOOLS.watch_tv).changes).toEqual({ boredom: -0.15, fatigue: -0.03, mood: 0.05 });
    expect(applyTool(mid, TOOLS.exercise).changes).toEqual({
      boredom: -0.2,
      fatigue: 0.15,
      hunger: 0.05,
      mood: 0.15,
      arousal: 0.15,
    });
    expect(applyTool(mid, TOOLS.wash_up).changes).toEqual({ fatigue: -0.03, mood: 0.08, arousal: -0.15 });
    expect(applyTool(mid, TOOLS.look_out_window).changes).toEqual({ boredom: -0.1, mood: 0.03, arousal: -0.05 });
  });

  it("have effects that do not depend on the state going in", () => {
    const worst = at({ hunger: 1, fatigue: 0.1, boredom: 1, loneliness: 1 }, { mood: -1, arousal: 1, willpower: 0 });
    for (const id of QUIET) expect(TOOLS[id].effects(worst)).toEqual(TOOLS[id].effects(calm));
  });

  it("never change loneliness and never answer approach: only a walk gets him out", () => {
    for (const id of QUIET) {
      expect(TOOLS[id].satisfies.approach).toBeUndefined();
      for (const loneliness of [0, 0.3, 0.6, 0.9, 1]) {
        const { state, changes } = applyTool(at({ loneliness }), TOOLS[id]);
        expect(changes.loneliness).toBeUndefined();
        expect(state.needs.loneliness).toBe(loneliness);
      }
    }
    // Across the whole catalog the walk is still the only one, and approach
    // is still unanswered in every state the gates distinguish.
    const lowersLoneliness = TOOL_IDS.filter((id) => applyTool(at({ loneliness: 0.6 }), TOOLS[id]).changes.loneliness !== undefined);
    expect(lowersLoneliness).toEqual(["take_a_walk"]);
    for (const fatigue of FATIGUES) {
      expect(bestToolFor("approach", at({ fatigue, loneliness: 1 }))).toBeUndefined();
      expect(bestToolFor("flee", at({ fatigue }, { arousal: 1, mood: -1 }))).toBeUndefined();
    }
  });

  it("leave the urge path where it was: express and fix are the hobby's below fatigue 0.85", () => {
    for (const fatigue of FATIGUES.filter((f) => f < 0.85)) {
      expect(bestToolFor("express", at({ fatigue }))?.id).toBe("pursue_hobby");
      expect(bestToolFor("fix", at({ fatigue }))?.id).toBe("pursue_hobby");
    }
  });

  it("leave withdraw to reflect when he is unsettled and to music when he is not, at any fatigue", () => {
    for (const fatigue of FATIGUES) {
      expect(bestToolFor("withdraw", at({ fatigue }))?.id).toBe("listen_to_music");
      for (const rest of unsettled) expect(bestToolFor("withdraw", at({ fatigue }, rest))?.id).toBe("reflect");
    }
  });

  it("leave rest to sleep and consume to eating, at any fatigue", () => {
    for (const fatigue of FATIGUES) {
      expect(bestToolFor("rest", at({ fatigue }))?.id).toBe("sleep");
      expect(bestToolFor("consume", at({ fatigue }))?.id).toBe("eat");
    }
  });

  it("the television exception: past the workbench's gate, express is watch_tv and fix is nothing", () => {
    for (const fatigue of FATIGUES.filter((f) => f >= 0.85)) {
      expect(bestToolFor("express", at({ fatigue }))?.id).toBe("watch_tv");
      expect(bestToolFor("fix", at({ fatigue }))).toBeUndefined();
    }
    // Right at the gate: 0.84 is still the workbench.
    expect(bestToolFor("express", at({ fatigue: 0.84 }))?.id).toBe("pursue_hobby");
  });

  it("never reach the accident threshold, in any state: that stays the walk's alone", () => {
    const steps = [0, 0.25, 0.5, 0.75, 1];
    let best = 0;
    for (const id of QUIET) {
      for (const hunger of steps)
        for (const fatigue of steps)
          for (const boredom of steps)
            for (const loneliness of [0, 1])
              for (const mood of [-1, 0, 1])
                for (const arousal of [0, 1]) {
                  const outcome = outcomeOf(applyTool(at({ hunger, fatigue, boredom, loneliness }, { mood, arousal }), TOOLS[id]).changes);
                  best = Math.max(best, outcome);
                  expect(outcome).toBeLessThan(STRONG_OUTCOME);
                }
    }
    // The best any of them does is exercise on a bored day, half the threshold.
    expect(best).toBeCloseTo(0.2);
  });

  it("score as the table above says: a book and exercise are good, the rest are not", () => {
    const mid = at({ hunger: 0.5, fatigue: 0.5, boredom: 0.5, loneliness: 0.5 }, { mood: 0, arousal: 0.5 });
    const outcome = (id: (typeof QUIET)[number]) => outcomeOf(applyTool(mid, TOOLS[id]).changes);
    expect(outcome("read")).toBeCloseTo(0.15);
    expect(outcome("exercise")).toBeCloseTo(0.2);
    expect(outcome("watch_tv")).toBeCloseTo(0.095);
    expect(outcome("wash_up")).toBeCloseTo(0.0875);
    expect(outcome("look_out_window")).toBeCloseTo(0.055);
    for (const id of ["watch_tv", "wash_up", "look_out_window"] as const) expect(outcome(id)).toBeLessThan(GOOD_OUTCOME);
  });
});
