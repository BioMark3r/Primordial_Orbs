import { describe, expect, it } from "vitest";
import { importMatchCode, exportMatchCode } from "../ui/utils/save";
import { replayFromStart } from "../ui/utils/replay";
import type { ReplayBundleV1 } from "../ui/utils/actionLog";
import { reducer } from "./reducer";
import { newGame } from "./setup";
import type { GameState } from "./types";

const draw = { type: "DRAW_2" } as const;

function nearExhaustion(): GameState {
  const state = newGame("LOCAL_2P", "LAND", "ICE", 1337);
  return {
    ...state,
    bag: [{ kind: "TERRAFORM", t: "WATER" }],
    discard: [{ kind: "TERRAFORM", t: "ICE" }, { kind: "TERRAFORM", t: "GAS" }],
  };
}

function replayDraw(initial: GameState, after: GameState) {
  const bundle: ReplayBundleV1 = {
    v: 1, app: "primordial-orbs", createdAt: 1, initial,
    entries: [{
      v: 1, id: "draw", at: 1, player: 0, type: draw.type, payload: null,
      result: { drawn: after.players[0].hand },
    }],
  };
  return replayFromStart(bundle, reducer);
}

describe("discard recycling", () => {
  it("preserves the last bag orb, refills deterministically, and replays the exact result", () => {
    const state = nearExhaustion();
    const after = reducer(state, draw);
    expect(after.players[0].hand).toHaveLength(2);
    expect(after.players[0].hand[0]).toEqual(state.bag[0]);
    expect(after.bag).toHaveLength(1);
    expect(after.discard).toEqual([]);
    expect(state.discard).toHaveLength(2);
    expect(reducer(structuredClone(state), draw)).toEqual(after);
    expect(replayDraw(state, after)).toEqual(after);
    const loaded = importMatchCode(exportMatchCode(state));
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(reducer(loaded.payload.state, draw)).toEqual(after);
  });

  it("allows play to proceed when both piles are empty", () => {
    const after = reducer({ ...nearExhaustion(), bag: [], discard: [] }, draw);
    expect(after.phase).toBe("PLAY");
    expect(after.players[0].hand).toEqual([]);
    expect(after.log[0]).toContain("drew 0");
  });

  it("preserves legacy draw behavior for saved matches and replays without the rule flag", () => {
    const state = nearExhaustion();
    delete state.recycleDiscards;
    const after = reducer(state, draw);
    expect(after.players[0].hand).toEqual(state.bag);
    expect(after.discard).toEqual(state.discard);
    expect(replayDraw(state, after)).toEqual(after);
    const loaded = importMatchCode(exportMatchCode(state));
    expect(loaded.ok).toBe(true);
    if (loaded.ok) expect(reducer(loaded.payload.state, draw)).toEqual(after);
  });
});
