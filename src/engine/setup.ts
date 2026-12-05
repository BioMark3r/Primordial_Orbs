import type { Core, GameState, Orb, PlayerState } from "./types";
import { IMPACT_CAP, HAND_CAP, MAX_PLANET_SLOTS, MIN_PLANET_SLOTS, MVP_PLANET_SLOTS, PLAY_CAP } from "./constants";
import { mulberry32, shuffleInPlace } from "./rng";
import { resetRoundFlags } from "./impacts";

function makeBag(): Orb[] {
  const bag: Orb[] = [];
  const terra: Core[] = ["LAND", "WATER", "ICE", "LAVA", "GAS"];
  const colo: any[] = ["PLANT", "ANIMAL", "SENTIENT", "HIGH_TECH"];
  const imp: any[] = ["METEOR", "TORNADO", "QUAKE", "SOLAR_FLARE", "DISEASE", "TEMPORAL_VORTEX"];

  for (let i = 0; i < 30; i++) bag.push({ kind: "TERRAFORM", t: terra[i % terra.length] });
  for (let i = 0; i < 20; i++) bag.push({ kind: "COLONIZE", c: colo[i % colo.length] });
  for (let i = 0; i < 19; i++) bag.push({ kind: "IMPACT", i: imp[i % imp.length] });
  bag.push({ kind: "IMPACT", i: "BLACK_HOLE" });
  return bag;
}

function makePlayer(core: Core, coreSize: number): PlayerState {
  return {
    hand: [],
    planet: {
      core,
      slots: Array.from({ length: coreSize }, (_, idx) =>
        idx === 0 ? ({ kind: "TERRAFORM", t: core } as Orb) : null
      ),
      locked: Array.from({ length: coreSize }, () => false),
    },
    abilities: {
      plant_block_used_round: false,
      hightech_redirect_used: false,
      land_free_terraform_used_turn: false,
      water_swap_used_turn: false,
      gas_redraw_used_turn: false,
      ice_shield_used_turn: false,
    },
    vulnerability: 0,
    instability_strikes: 0,
  };
}

export function newGame(
  mode: GameState["mode"],
  coreP0: Core,
  coreP1: Core,
  seed = Date.now(),
  options?: { handCap?: number; coreSize?: number; recycleDiscards?: boolean }
): GameState {
  const rnd = mulberry32(seed);
  const bag = shuffleInPlace(makeBag(), rnd);

  const handCap = Math.max(2, Math.min(7, Math.trunc(options?.handCap ?? HAND_CAP)));
  const requestedCoreSize = options?.coreSize ?? MVP_PLANET_SLOTS;
  const coreSize = Number.isFinite(requestedCoreSize)
    ? Math.max(MIN_PLANET_SLOTS, Math.min(MAX_PLANET_SLOTS, Math.trunc(requestedCoreSize)))
    : MVP_PLANET_SLOTS;

  let state: GameState = {
    mode,
    seed,
    handCap,
    coreSize,
    recycleDiscards: options?.recycleDiscards ?? true,
    phase: "DRAW",
    turn: 1,
    active: 0,
    bag,
    discard: [],
    players: [makePlayer(coreP0, coreSize), makePlayer(coreP1, coreSize)],
    planetHistory: [[], []],
    counters: { playsRemaining: PLAY_CAP, impactsRemaining: IMPACT_CAP },
    log: [`Game start (${mode}). Player 1 core ${coreP0}. Player 2 core ${coreP1}. Seed ${seed}.`],
  };


  // Seed per-player planet history with initial planets
  state = {
    ...state,
    planetHistory: [[{ ...state.players[0].planet }], [{ ...state.players[1].planet }]],
  };
  state = resetRoundFlags(state);
  return state;
}
