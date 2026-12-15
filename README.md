# Ingenium

A headless simulation engine for small simulated people. Each resident has needs that build, urges that pull, plans that sometimes lose to those urges, and habits that form from what keeps paying off. Every decision is written to an event log along with what caused it, and the same seed always produces the same log, byte for byte.

The engine has no graphics and no user interface. Its output is data. Anything that shows a run to a person, such as a web page or a game, is a separate front end that reads that data.

## What a resident is

Two layers, running at different speeds.

**The brain** runs every two-hour slot and is fully deterministic:

- Four needs (hunger, fatigue, boredom, loneliness) drift upward at rates set by the resident's archetype. Mood, arousal, and willpower move with them.
- The needs become **urges**: `consume`, `rest`, `express`, `fix`, `approach`, `withdraw`, `flee`.
- A scheduler picks one action per slot by ordered rules: an urgent need, a due habit, a planned intention, an impulse, the strongest urge, or nothing.
- Actions are **tools** from a shared catalog (`eat`, `sleep`, `listen_to_music`, `pursue_hobby`, `reflect`, `take_a_walk`). Each tool is tagged with the urges it answers, so the brain never knows a tool by name.

**The mind** runs once a day and watches every slot:

- At dawn it makes a plan: a few intentions and policies for the day.
- When a plan and an urge disagree, holding the plan costs **willpower**. When willpower runs out, the urge wins, and the mind remembers it as a rationalization.
- A **habit observer** scores every action and forms habits four ways: reinforcement, accident, superstition, and coping. Habits strengthen, weaken, and break.
- Events that stand out become **memories**, stored as pointers to the events themselves.

The mind is a deterministic stand-in today. It sits where a language model will go, and its output is validated the way a model's will be.

## Try it

Requires Node 24 and pnpm 11.

```bash
pnpm install
pnpm sim --seed 42 --days 1
```

```
Mon 00:00  walt      plan: intends listen_to_music 12:00–14:00 p2, pursue_hobby 14:00–20:00 p3, eat 20:00–22:00 p2; policies: not pursue_hobby before 08:00; eat at most 3
Mon 00:00  walt      fatigue low → urgent (0.775)
Mon 00:00  walt      sleep (need override: fatigue)
Mon 06:00  walt      eat (urge: consume 0.475)
Mon 10:00  walt      idle
Mon 12:00  walt      listen_to_music (intention, overrode express 0.39, willpower -0.2836)
Mon 14:00  walt      pursue_hobby (intention)
Mon 22:00  walt      review: kept 3, dropped 0, carried 0, overrides 0, habits +0 −0
```

That is an excerpt of one day for Walt, the default resident. The text is rendered from structured events; prose is never stored.

| Command | Does |
|---|---|
| `pnpm sim` | Walt's week (`--seed 1 --days 7`) as rendered text |
| `pnpm sim --seed <n or string> --days <n>` | Another seed or length |
| `pnpm sim --json` | The events as JSONL on stdout |
| `pnpm sim --out [<dir>]` | Writes a run folder, by default `runs/seed-<seed>/` |

## The run folder

`pnpm sim --out` writes three files:

```
run.json          seed, days, engine_version, schema_version, residents, config
events.jsonl      one event per line: decisions and threshold crossings, with causes
snapshots.jsonl   one row per resident per slot: the numeric levels
```

An event is one flat object:

```json
{"id":18,"day":1,"slot":5,"actor":"walt","layer":"brain","type":"tool.chosen","causes":[],"data":{"rule":"idle","tool":null}}
```

`causes` lists the earlier events that led to this one, so "why did this happen?" is a walk back through the log. The full reference, with every event type and a pandas and DuckDB quickstart, is [docs/event-log.md](docs/event-log.md).

The run folder is the contract for anything built on the engine. `schema_version` changes when the shape of the log changes.

## Using it from code

The engine is a source-only workspace package. It is not published to npm.

```ts
import { renderEvent, runSim, standardHooks } from "ingenium";

const run = runSim({ seed: 42, days: 7, hooks: standardHooks() });

for (const event of run.events) {
  console.log(renderEvent(event, { startWeekday: run.meta.config.start_weekday }));
}
```

`runSim` does no I/O and returns `{ meta, events, snapshots }`. `standardHooks()` is a whole resident, brain and mind together. Reading files, writing files, and talking to anything outside is the caller's job.

## The rules the engine keeps

These are enforced by lint in `packages/ingenium/eslint.config.js`, not by convention.

- **No runtime dependencies.** The engine imports only its own files.
- **No wall clock and no ambient randomness.** Time comes from the sim clock and randomness from seeded streams, so a seed reproduces its run exactly.
- **No I/O.** Inputs arrive as arguments. Output is returned as data.
- **Tools are the only way state changes**, other than the per-slot drift.
- **Outside input is recorded.** Model output and player actions will enter a run as events, so a run folder holds everything needed to replay it.

## Status

Version 0.1.0, schema version 1. Early, and changing.

Built today:

- One resident, Walt, with one archetype, the Recluse
- The brain, the stand-in mind, habits, memory, and the event log
- The command-line runner

Not built yet:

- Any language model call
- More than one resident, and anything that passes between residents
- Places
- The third layer in the design, a slower self-model that reflects and revises

Planning happens in GitHub issues. The design ideas behind the engine are in [docs/EngineIdeas.md](docs/EngineIdeas.md).

## Repository layout

| Path | What |
|---|---|
| [`packages/ingenium`](packages/ingenium) | The engine. Pure TypeScript, tests beside the source. |
| [`apps/sim`](apps/sim) | The command-line runner. All of the I/O lives here. |
| [`apps/web`](apps/web) | A placeholder web shell for a game planned on the engine. Today it is a title page and a health endpoint. |
| [`docs/TechnicalGuide.md`](docs/TechnicalGuide.md) | How the engine works and why, module by module. |
| [`docs/event-log.md`](docs/event-log.md) | The event log reference. |
| [`docs/decisions`](docs/decisions) | Architecture decision records. |

## Development

```bash
pnpm typecheck
pnpm lint
pnpm test
```

CI runs all three. Work goes issue, then branch, then pull request; [AGENTS.md](AGENTS.md) has the details.

Merging to `main` also builds and deploys the web shell. See the [Technical Guide § 6](docs/TechnicalGuide.md#6-deployment-on-orchid) before changing anything under `apps/web`, `deploy/`, or `compose.yaml`.

## License

[MIT](LICENSE)
