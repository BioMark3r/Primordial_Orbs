import {
  chooseNextIntentByDifficulty,
  findEmptySlots,
  listValidColonizePlacements,
  listValidTerraformPlacements,
} from "../src/ai/basicAi";
import { COLONIZE_REQ, DRAW_N, MAX_PLANET_SLOTS, MIN_PLANET_SLOTS, MVP_PLANET_SLOTS } from "../src/engine/constants";
import { reducer } from "../src/engine/reducer";
import { planetColonizeSet, planetTerraformSet } from "../src/engine/rules";
import { mulberry32, shuffleInPlace } from "../src/engine/rng";
import { newGame } from "../src/engine/setup";
import type { Core, GameState } from "../src/engine/types";

const cores: Core[] = ["LAND", "WATER", "ICE", "LAVA", "GAS"];
const seedsPerMatchup = 20;
const turnLimit = 120;
const coreSize = Number(process.argv[2] ?? MVP_PLANET_SLOTS);
if (!Number.isInteger(coreSize) || coreSize < MIN_PLANET_SLOTS || coreSize > MAX_PLANET_SLOTS) {
  throw new Error(`Pass a core size from ${MIN_PLANET_SLOTS} to ${MAX_PLANET_SLOTS}.`);
}

function snapshot(state: GameState) {
  return {
    turn: Math.min(state.turn, turnLimit),
    bag: state.bag.length,
    discard: state.discard.length,
    planets: ([0, 1] as const).map((player) => ({
      occupied: state.players[player].planet.slots.filter(Boolean).length,
      hand: state.players[player].hand.length,
      terraform: [...planetTerraformSet(state, player)],
      colonize: [...planetColonizeSet(state, player)],
    })),
  };
}

const variants = ["baseline", "recycle", "reserve", "combined"] as const;
type Variant = typeof variants[number];

function ascensionCapacity(state: GameState, player: 0 | 1): number {
  const terrain = planetTerraformSet(state, player);
  const colonies = planetColonizeSet(state, player);
  const currentTerrainTypes = terrain.size;
  if (!colonies.has("PLANT")) {
    terrain.add("LAND");
    terrain.add("WATER");
  }
  const neededTerrainTypes = colonies.has("HIGH_TECH") ? terrain.size : Math.max(3, terrain.size);
  const missingColonies = Object.keys(COLONIZE_REQ).length - colonies.size;
  return findEmptySlots(state, player).length - missingColonies - (neededTerrainTypes - currentTerrainTypes);
}

function playMatch(coreP0: Core, coreP1: Core, seed: number, variant: Variant, trace = false) {
  const recycle = variant === "recycle" || variant === "combined";
  const reserve = variant === "reserve" || variant === "combined";
  let state = newGame("VS_AI", coreP0, coreP1, seed, { coreSize });
  let checkedTurn = 0;
  let turnsWithoutPlacement = 0;
  let fullBoardTurns = 0;
  let playTurns = 0;
  let emptyBagTurn: number | undefined;
  const checkpoints: ReturnType<typeof snapshot>[] = [];

  while (state.phase !== "GAME_OVER" && state.turn <= turnLimit) {
    const player = state.active;
    if (state.phase === "PLAY" && state.turn !== checkedTurn) {
      checkedTurn = state.turn;
      playTurns += 1;
      if (!listValidTerraformPlacements(state, player).length && !listValidColonizePlacements(state, player).length) {
        turnsWithoutPlacement += 1;
        if (state.players[player].planet.slots.every((orb, index) => orb !== null || state.players[player].planet.locked[index])) fullBoardTurns += 1;
      }
    }

    const capacity = reserve && state.phase === "PLAY" ? ascensionCapacity(state, player) : 0;
    const move = chooseNextIntentByDifficulty(state, player, "BALANCED", "HARD", reserve ? (intent) => {
      const after = reducer(state, intent);
      return ascensionCapacity(after, player) >= Math.min(0, capacity);
    } : undefined);
    let next: GameState;
    switch (move?.type) {
      case "DRAW_2":
        if (recycle && state.bag.length < DRAW_N && state.discard.length > 0) {
          const shuffled = shuffleInPlace([...state.discard], mulberry32(seed ^ state.turn));
          state = { ...state, discard: [], bag: [...shuffled, ...state.bag] };
        }
        next = reducer(state, move);
        break;
      case "PLAY_TERRAFORM":
      case "PLAY_COLONIZE":
      case "PLAY_IMPACT":
      case "GAS_REDRAW":
      case "END_PLAY":
      case "ADVANCE":
        next = reducer(state, move);
        break;
      case "DISCARD_FROM_HAND":
        next = reducer(state, { type: move.type, index: move.handIndex });
        break;
      case "WATER_SWAP":
        next = reducer(state, { type: move.type, slotA: move.a, slotB: move.b });
        break;
      default:
        if (move) throw new Error(`Unexpected CPU intent: ${move.type}`);
        next = reducer(state, { type: state.phase === "PLAY" ? "END_PLAY" : "ADVANCE" });
    }
    if (next === state) return summarize("stalled");
    if (next.bag.length === 0) emptyBagTurn ??= state.turn;
    if (trace && next.turn !== state.turn && state.turn % 20 === 0) checkpoints.push(snapshot(state));
    state = next;
  }

  return summarize(state.winner ?? "turn cap");

  function summarize(result: 0 | 1 | "stalled" | "turn cap") {
    return {
      result, turns: Math.min(state.turn, turnLimit), playTurns, turnsWithoutPlacement, fullBoardTurns,
      emptyBagTurn, final: snapshot(state), checkpoints,
    };
  }
}

const pairings = cores.flatMap((first) => cores.map((second) => ({
  first, second,
  matches: Array.from({ length: seedsPerMatchup }, (_, index) => {
    const seed = index + 1;
    return {
      seed,
      baseline: playMatch(first, second, seed, "baseline"),
      recycle: playMatch(first, second, seed, "recycle"),
      reserve: playMatch(first, second, seed, "reserve"),
      combined: playMatch(first, second, seed, "combined"),
    };
  }),
})));

type Match = ReturnType<typeof playMatch>;

function stats(matches: Match[]) {
  const capped = matches.filter((match) => match.result === "turn cap");
  const wins = matches.filter((match) => typeof match.result === "number");
  const maxColonizationAtCap = capped.map((match) => Math.max(...match.final.planets.map((planet) => planet.colonize.length)));
  const count = (predicate: (match: Match) => boolean) => matches.filter(predicate).length;
  const sum = (key: "playTurns" | "turnsWithoutPlacement" | "fullBoardTurns") =>
    matches.reduce((total, match) => total + match[key], 0);
  const noPlacement = sum("turnsWithoutPlacement");
  return {
    firstWins: count((match) => match.result === 0),
    secondWins: count((match) => match.result === 1),
    capped: capped.length,
    stalled: count((match) => match.result === "stalled"),
    emptyBagAtCap: capped.filter((match) => match.final.bag === 0).length,
    bothHandsEmptyAtCap: capped.filter((match) => match.final.planets.every((planet) => planet.hand === 0)).length,
    fullPlanetAtCap: capped.filter((match) => match.final.planets.some((planet) => planet.occupied === coreSize)).length,
    oneTypeFromWinAtCap: maxColonizationAtCap.filter((count) => count === 3).length,
    blockedPct: Number((100 * noPlacement / Math.max(1, sum("playTurns"))).toFixed(1)),
    fullBoardBlocks: sum("fullBoardTurns"),
    meanWinTurn: wins.length > 0
      ? Number((wins.reduce((total, match) => total + match.turns, 0) / wins.length).toFixed(1))
      : null,
  };
}

console.log(`Hard Balanced CPU mirror matches with ${coreSize} planet slots. ${seedsPerMatchup} paired seeds per matchup, ${turnLimit}-turn cap.`);
console.log("Simulator policies: refill from discard below two orbs, reserve space for Ascension, or apply both.");
const all = pairings.flatMap(({ first, second, matches }) => matches.map((match) => ({ first, second, ...match })));
console.table(variants.map((variant) => ({
  variant,
  ...stats(all.map((match) => match[variant])),
})));
for (const variant of variants.slice(1)) {
  const converted = all.filter((match) => match.baseline.result === "turn cap" && typeof match[variant].result === "number").length;
  const regressed = all.filter((match) => typeof match.baseline.result === "number" && match[variant].result === "turn cap").length;
  console.log(`${variant}: ${converted} capped matches became wins, ${regressed} wins became capped matches.`);
}
console.table(pairings.map(({ first, second, matches }) => {
  const baseline = stats(matches.map((match) => match.baseline));
  const recycle = stats(matches.map((match) => match.recycle));
  return {
    first, second,
    baselineWins: baseline.firstWins + baseline.secondWins,
    recycleWins: recycle.firstWins + recycle.secondWins,
    reserveWins: matches.filter((match) => typeof match.reserve.result === "number").length,
    combinedWins: matches.filter((match) => typeof match.combined.result === "number").length,
    baselineBlockedPct: baseline.blockedPct,
    recycleBlockedPct: recycle.blockedPct,
  };
}));

const representative = [
  { label: "converted", match: all.find((m) => m.baseline.result === "turn cap" && typeof m.reserve.result === "number") },
  { label: "regressed", match: all.find((m) => typeof m.baseline.result === "number" && m.reserve.result === "turn cap") },
  { label: "still capped", match: all.find((m) => m.baseline.result === "turn cap" && m.reserve.result === "turn cap") },
];

for (const { label, match } of representative) {
  if (!match) continue;
  const { first, second, seed } = match;
  console.log(JSON.stringify({
    label, first, second, seed,
    baseline: playMatch(first, second, seed, "baseline", true),
    reserve: playMatch(first, second, seed, "reserve", true),
  }));
}
