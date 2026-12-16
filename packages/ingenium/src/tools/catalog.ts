/**
 * The tool catalog.
 *
 * A tool is something a resident can do with a slot. Tools are **the only
 * mutation path** for brain state (epic #1, ADR-0003): the scheduler picks
 * one, `applyTool` applies its effects, and the loop logs `tool.used` with
 * the exact changes. Nothing else edits a need or a mood except the per-slot
 * drift, which the snapshots record.
 *
 * ## Organized by urge
 *
 * Each tool is tagged with the urges it satisfies and how well (0..1). That
 * is how the brain finds a tool without knowing any tool by name: it wants
 * `rest`, and `bestToolFor("rest")` answers `sleep`. The weights are also
 * what the willpower calculation reads: an intention to pursue the hobby
 * when the strongest urge is `rest` is a fight, because the hobby satisfies
 * no `rest` at all.
 *
 * ## The tools of Milestone 0
 *
 * | Tool              | Satisfies            | Condition            |
 * |-------------------|----------------------|----------------------|
 * | `eat`             | consume              |                      |
 * | `sleep`           | rest                 |                      |
 * | `listen_to_music` | rest, withdraw       |                      |
 * | `pursue_hobby`    | express, fix         | not exhausted        |
 * | `reflect`         | withdraw             | unsettled            |
 * | `take_a_walk`     | express (weakly)     | not tired            |
 * | `read`            | withdraw, express    | not worn out         |
 * | `watch_tv`        | rest, express        |                      |
 * | `exercise`        | express, fix         | rested               |
 * | `wash_up`         | withdraw, rest       |                      |
 * | `look_out_window` | withdraw, express    |                      |
 *
 * The last six are **off the urge path**: each answers its urges more
 * weakly than a tool above it that is available whenever it is, so
 * `bestToolFor` never returns one of them while that tool can be used. He
 * does them because he planned to, on a whim, or out of habit. Each of the
 * five quiet ones still answers two urges where it honestly can, because an
 * intention costs willpower only against urges its tool doesn't answer at
 * all (brain/scheduler.ts `servedBy`), and a plan for a tool that answers
 * one narrow urge is expensive to hold.
 *
 * The one exception is deliberate. Past the workbench's gate nothing else
 * answers `express`, so too tired to tinker and still bored, he watches
 * television.
 *
 * Effects may depend on state. Eating when not hungry satisfies less; the
 * same meal that fixes a real hunger barely registers after a snack.
 *
 * Sleep is deliberately an ordinary tool with no time-of-day condition. It
 * is chosen when `rest` is the strongest urge, and `rest` follows fatigue,
 * whose drift follows the clock (brain/drift.ts). Night happens because
 * the pressure to sleep peaks then, not because the catalog says so.
 */

import { type BrainState, type Level, LEVELS, type Needs, clamp, clamp01, levelOf, round4 } from "../brain/state.ts";
import type { Urge } from "../brain/urges.ts";

// New tools are appended, never inserted, so every catalog-order tie-break
// among the earlier ones is unchanged: `take_a_walk` after the first five,
// then the five quiet tools after the first six.
export const TOOL_IDS = [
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
] as const;
export type ToolId = (typeof TOOL_IDS)[number];

/**
 * What a tool does to the state, as deltas. Needs and arousal move on their
 * 0..1 scales, mood on -1..1, willpower on 0..1. Anything omitted is
 * unchanged. These are requested deltas; clamping may shorten them, and
 * `tool.used` records what actually happened.
 */
export interface Effects {
  readonly needs?: Partial<Needs>;
  readonly mood?: number;
  readonly arousal?: number;
  readonly willpower?: number;
}

export interface Tool {
  readonly id: ToolId;
  /** The urges this tool answers and how well, 0..1. Absent means not at all. */
  readonly satisfies: Readonly<Partial<Record<Urge, number>>>;
  /** The effects of one slot spent on this tool, given the state going in. */
  effects(state: BrainState): Effects;
  /** Whether the tool can be used now. Absent means always. */
  available?(state: BrainState): boolean;
}

export const TOOLS: Readonly<Record<ToolId, Tool>> = {
  eat: {
    id: "eat",
    satisfies: { consume: 1 },
    effects: (s) => ({
      // A meal clears up to 0.5 of hunger, but never more than there is:
      // eating at 0.2 hunger clears 0.2, which is "satisfies less".
      needs: { hunger: -Math.min(s.needs.hunger, 0.5), boredom: -0.05 },
      // The comfort of a meal scales with how hungry he was.
      mood: 0.1 * s.needs.hunger,
    }),
  },

  sleep: {
    id: "sleep",
    satisfies: { rest: 1 },
    effects: () => ({
      // One slot of sleep clears 0.2 of fatigue against the night's drift
      // of about 0.09, so a night is four or five slots: eight to ten hours.
      // Asleep, nobody is bored and the body burns slowly, so sleep also
      // holds boredom flat and halves hunger's climb (both are drift
      // offsets, sized against the Recluse's rates). Without this he wakes
      // at 02:00 for a snack or his workbench.
      needs: { fatigue: -0.2, boredom: -0.08, hunger: -0.035 },
      // Sleep is the main willpower refill: a four-slot night restores
      // about a third of a bar, on top of the slow trickle in drift. Sized
      // so that a day of holding intentions against urges can run the bar
      // down by evening, which is what makes overrides possible at all.
      willpower: 0.08,
      arousal: -0.15,
      mood: 0.03,
    }),
  },

  listen_to_music: {
    id: "listen_to_music",
    satisfies: { rest: 0.4, withdraw: 0.6 },
    effects: () => ({
      needs: { boredom: -0.25, fatigue: -0.05 },
      mood: 0.15,
      arousal: -0.15,
    }),
  },

  pursue_hobby: {
    id: "pursue_hobby",
    satisfies: { express: 0.7, fix: 0.6 },
    // Too tired to tinker. Past this he'll sleep, or sit with his records.
    available: (s) => s.needs.fatigue < 0.85,
    effects: () => ({
      needs: { boredom: -0.4, fatigue: 0.05 },
      mood: 0.2,
      // Absorbing work keys him up a little, which is what later pulls him
      // toward withdrawing.
      arousal: 0.1,
    }),
  },

  reflect: {
    id: "reflect",
    satisfies: { withdraw: 0.8 },
    // There has to be something to settle. Calm and content, he'd rather
    // put a record on; this is what keeps reflect from being the default
    // answer to every mild `withdraw`.
    available: (s) => s.arousal >= 0.5 || s.mood <= -0.25,
    effects: (s) => ({
      arousal: -0.3,
      // Reflection moves a bad mood toward neutral; it doesn't make a good
      // one better. In M0 that's all it does; later it feeds the self-model.
      mood: s.mood < 0 ? Math.min(0.1, -s.mood) : 0,
      needs: { boredom: 0.05 },
    }),
  },

  take_a_walk: {
    id: "take_a_walk",
    // A weak answer to boredom, and deliberately weaker than the workbench:
    // the urge rule never reaches for a walk while the hobby is available,
    // and the hobby is available whenever the walk is. So a walk only
    // happens because he planned one, on a whim, or out of habit. A Recluse
    // doesn't crave the street; he sometimes makes himself go.
    satisfies: { express: 0.5 },
    // He won't go out tired. Stricter than the hobby's gate, which keeps
    // the walk off the urge path even when the workbench is out of reach.
    available: (s) => s.needs.fatigue < 0.7,
    effects: (s) => {
      // How shut-in he has been: nothing until loneliness reaches the `low`
      // band, 1 when it is maxed. A walk after a normal day is pleasant.
      // A walk after a week indoors, a nod from a neighbour, is the best
      // hour he's had: the one strong outcome that can form an `accident`
      // habit (habits/observer.ts). See the table in catalog.test.ts.
      const shutIn = clamp01((s.needs.loneliness - 0.4) / 0.6);
      return {
        // Seeing the street takes the edge off loneliness without answering
        // `approach`: nobody was called, nothing was asked. That urge stays
        // unmet on purpose.
        needs: { boredom: -0.3, loneliness: -0.15, fatigue: 0.1 },
        mood: 0.1 + 0.25 * shutIn,
        arousal: -0.1,
      };
    },
  },

  // The five quiet tools. None changes loneliness and none answers
  // `approach`: only a walk gets him out of the house, and nothing gets him
  // company. None can delight either: the best of them is well short of the
  // accident threshold in any state (habits/observer.ts).

  read: {
    id: "read",
    // A book is a place to go, and something to do. Weaker than a record on
    // `withdraw` and than the workbench on `express`, so neither urge ever
    // reaches for it.
    satisfies: { withdraw: 0.5, express: 0.3 },
    // The page swims when he is worn out.
    available: (s) => s.needs.fatigue < 0.8,
    effects: () => ({
      needs: { boredom: -0.2 },
      mood: 0.1,
      arousal: -0.1,
    }),
  },

  watch_tv: {
    id: "watch_tv",
    // Half rest, half something to look at. No condition: it asks nothing
    // of him. That is what makes it the one quiet tool on the urge path:
    // past the workbench's gate (fatigue 0.85) the walk, the book, and the
    // exercise are gated out too, and television is the best answer to
    // `express` that is left. It does not answer `fix`, so that urge still
    // goes unanswered there.
    satisfies: { rest: 0.3, express: 0.3 },
    effects: () => ({
      // It passes the time and little else: the outcome lands just under
      // "good", so an evening of television is not something to build on.
      needs: { boredom: -0.15, fatigue: -0.03 },
      mood: 0.05,
    }),
  },

  exercise: {
    id: "exercise",
    // Something to do with the restlessness, and with a bad mood. Weaker
    // than the workbench on both, and gated out long before it is.
    satisfies: { express: 0.4, fix: 0.4 },
    // Only when rested. The strictest gate in the catalog.
    available: (s) => s.needs.fatigue < 0.6,
    effects: () => ({
      // It costs: tired after, and hungry sooner. The lift is real.
      needs: { boredom: -0.2, fatigue: 0.15, hunger: 0.05 },
      mood: 0.15,
      arousal: 0.15,
    }),
  },

  wash_up: {
    id: "wash_up",
    // A door that locks and hot water. There is no hygiene need behind it:
    // washing is something he plans, not something that presses.
    satisfies: { withdraw: 0.4, rest: 0.2 },
    effects: () => ({
      needs: { fatigue: -0.03 },
      mood: 0.08,
      arousal: -0.15,
    }),
  },

  look_out_window: {
    id: "look_out_window",
    // The street from behind the curtain. He watches it; he isn't in it,
    // which is why it leaves loneliness where it was.
    satisfies: { withdraw: 0.3, express: 0.2 },
    effects: () => ({
      needs: { boredom: -0.1 },
      mood: 0.03,
      arousal: -0.05,
    }),
  },
};

/** True when the tool's condition, if any, holds. */
export function isAvailable(tool: Tool, state: BrainState): boolean {
  return tool.available ? tool.available(state) : true;
}

/** The tools usable now, in catalog order. */
export function availableTools(state: BrainState): Tool[] {
  return TOOL_IDS.map((id) => TOOLS[id]).filter((tool) => isAvailable(tool, state));
}

/**
 * The available tool that best satisfies an urge, or undefined when none
 * does (`approach` in M0). Ties break in catalog order, so the choice is
 * deterministic.
 */
export function bestToolFor(urge: Urge, state: BrainState): Tool | undefined {
  let best: Tool | undefined;
  let bestWeight = 0;
  for (const tool of availableTools(state)) {
    const weight = tool.satisfies[urge] ?? 0;
    if (weight > bestWeight) {
      best = tool;
      bestWeight = weight;
    }
  }
  return best;
}

/**
 * What a tool actually changed, per level, after clamping. Zero changes are
 * omitted, so `{ hunger: -0.5, mood: 0.03 }` reads as the whole story. This
 * is the `tool.used` event's `data.changes`.
 */
export type Changes = Readonly<Partial<Record<Level, number>>>;

/**
 * Apply one slot of a tool. Pure: returns the new state and the realized
 * changes. The changes are measured after clamping, not copied from the
 * effects, so a `fatigue: -0.2` on a fatigue of 0.1 records `-0.1`.
 */
export function applyTool(state: BrainState, tool: Tool): { state: BrainState; changes: Changes } {
  const fx = tool.effects(state);

  const next: BrainState = {
    needs: {
      hunger: clamp01(state.needs.hunger + (fx.needs?.hunger ?? 0)),
      fatigue: clamp01(state.needs.fatigue + (fx.needs?.fatigue ?? 0)),
      boredom: clamp01(state.needs.boredom + (fx.needs?.boredom ?? 0)),
      loneliness: clamp01(state.needs.loneliness + (fx.needs?.loneliness ?? 0)),
    },
    mood: clamp(state.mood + (fx.mood ?? 0), -1, 1),
    arousal: clamp01(state.arousal + (fx.arousal ?? 0)),
    willpower: clamp01(state.willpower + (fx.willpower ?? 0)),
  };

  // Measure the realized delta per level; drop the ones that didn't move.
  const changes: Partial<Record<Level, number>> = {};
  for (const level of LEVELS) {
    const delta = round4(levelOf(next, level) - levelOf(state, level));
    if (delta !== 0) changes[level] = delta;
  }

  return { state: next, changes };
}
