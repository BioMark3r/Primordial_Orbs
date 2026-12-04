import { describe, expect, it } from "vitest";
import { reducer } from "./reducer";
import { newGame } from "./setup";
import type { Orb } from "./types";
import { decodeSetupConfig, DEFAULT_SETUP_CONFIG, encodeSetupConfig } from "../ui/utils/shareLink";
import { exportMatchCode, importMatchCode } from "../ui/utils/save";

describe("planet capacity for Ascension", () => {
  it("defaults to eight slots and upgrades undersized setups and shared links to seven", () => {
    const defaultMatch = newGame("LOCAL_2P", "LAND", "ICE", 1);
    expect(defaultMatch.players.map(({ planet }) => planet.slots.length)).toEqual([8, 8]);

    const match = newGame("VS_AI", "LAND", "ICE", 1, { coreSize: 4 });
    expect(match.players.map(({ planet }) => planet.slots.length)).toEqual([7, 7]);
    const legacyLink = encodeSetupConfig({ ...DEFAULT_SETUP_CONFIG, coreSize: 6 });
    expect(decodeSetupConfig(legacyLink)?.coreSize).toBe(7);
  });

  it("allows Ascension on the minimum board through normal placement and win checks", () => {
    let state = newGame("LOCAL_2P", "LAND", "ICE", 1, { coreSize: 7 });
    const placements: [Orb, "PLAY_TERRAFORM" | "PLAY_COLONIZE"][] = [
      [{ kind: "TERRAFORM", t: "WATER" }, "PLAY_TERRAFORM"],
      [{ kind: "TERRAFORM", t: "GAS" }, "PLAY_TERRAFORM"],
      [{ kind: "COLONIZE", c: "PLANT" }, "PLAY_COLONIZE"],
      [{ kind: "COLONIZE", c: "ANIMAL" }, "PLAY_COLONIZE"],
      [{ kind: "COLONIZE", c: "SENTIENT" }, "PLAY_COLONIZE"],
      [{ kind: "COLONIZE", c: "HIGH_TECH" }, "PLAY_COLONIZE"],
    ];

    for (const [index, [orb, type]] of placements.entries()) {
      state.phase = "PLAY";
      state.players[0].hand = [orb];
      state.counters.playsRemaining = 2;
      state = reducer(state, { type, handIndex: 0, slotIndex: index + 1 });
      expect(state.players[0].planet.slots[index + 1]).toEqual(orb);
    }

    state = reducer(state, { type: "END_PLAY" });
    state = reducer(state, { type: "ADVANCE" });
    state = reducer(state, { type: "ADVANCE" });
    expect(state.phase).toBe("GAME_OVER");
    expect(state.winner).toBe(0);
  });

  it("appends unlocked slots to old saves and their rewind snapshots", () => {
    const legacy = newGame("LOCAL_2P", "LAND", "ICE", 1);
    legacy.coreSize = 6;
    for (const planet of [...legacy.players.map((player) => player.planet), ...legacy.planetHistory.flat()]) {
      planet.slots = planet.slots.slice(0, 6);
      planet.locked = planet.locked.slice(0, 6);
    }
    const result = importMatchCode(exportMatchCode(legacy));
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);

    const loaded = result.payload.state;
    expect(loaded.coreSize).toBe(7);
    expect(loaded.players[0].planet.slots).toEqual([...legacy.players[0].planet.slots, null]);
    expect(loaded.players[0].planet.locked[6]).toBe(false);
    expect(loaded.planetHistory[0][0].slots).toHaveLength(7);
  });
});
