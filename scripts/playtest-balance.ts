import {
  chooseNextIntentByDifficulty,
  listValidColonizePlacements,
  listValidTerraformPlacements,
} from "../src/ai/basicAi";
import { MAX_PLANET_SLOTS, MIN_PLANET_SLOTS, MVP_PLANET_SLOTS } from "../src/engine/constants";
import { reducer } from "../src/engine/reducer";
import { newGame } from "../src/engine/setup";
import type { Core, GameState } from "../src/engine/types";

const cores: Core[] = ["LAND", "WATER", "ICE", "LAVA", "GAS"];
const seedsPerMatchup = 20;
const turnLimit = 120;
const coreSize = Number(process.argv[2] ?? MVP_PLANET_SLOTS);
if (!Number.isInteger(coreSize) || coreSize < MIN_PLANET_SLOTS || coreSize > MAX_PLANET_SLOTS) {
  throw new Error(`Pass a core size from ${MIN_PLANET_SLOTS} to ${MAX_PLANET_SLOTS}.`);
}

function playMatch(coreP0: Core, coreP1: Core, seed: number) {
  let state = newGame("VS_AI", coreP0, coreP1, seed, { coreSize });
  let checkedTurn = 0;
  let turnsWithoutPlacement = 0;

  while (state.phase !== "GAME_OVER" && state.turn <= turnLimit) {
    const player = state.active;
    if (state.phase === "PLAY" && state.turn !== checkedTurn) {
      checkedTurn = state.turn;
      if (!listValidTerraformPlacements(state, player).length && !listValidColonizePlacements(state, player).length) {
        turnsWithoutPlacement += 1;
      }
    }

    const move = chooseNextIntentByDifficulty(state, player, "BALANCED", "HARD");
    let next: GameState;
    switch (move?.type) {
      case "DRAW_2":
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
    if (next === state) {
      return { result: "stalled", turns: state.turn, turnsWithoutPlacement };
    }
    state = next;
  }

  const result = state.winner === undefined ? "turn cap" : state.winner;
  return { result, turns: Math.min(state.turn, turnLimit), turnsWithoutPlacement };
}

const results = cores.flatMap((first) => cores.map((second) => {
  let firstWins = 0;
  let secondWins = 0;
  let capped = 0;
  let stalled = 0;
  let turns = 0;
  let turnsWithoutPlacement = 0;
  for (let seed = 1; seed <= seedsPerMatchup; seed += 1) {
    const match = playMatch(first, second, seed);
    if (match.result === 0) firstWins += 1;
    if (match.result === 1) secondWins += 1;
    if (match.result === "turn cap") capped += 1;
    if (match.result === "stalled") stalled += 1;
    turns += match.turns;
    turnsWithoutPlacement += match.turnsWithoutPlacement;
  }

  return {
    first,
    second,
    firstWins,
    secondWins,
    capped,
    stalled,
    meanTurns: Number((turns / seedsPerMatchup).toFixed(1)),
    meanTurnsWithoutOpeningPlacement: Number((turnsWithoutPlacement / seedsPerMatchup).toFixed(1)),
  };
}));

console.log(`Hard Balanced CPU mirror matches with ${coreSize} planet slots. ${seedsPerMatchup} seeds per ordered matchup, ${turnLimit}-turn cap.`);
console.table(results);
