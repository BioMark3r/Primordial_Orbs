import { describe, expect, it } from "vitest";
import { newGame } from "../../engine/setup";
import { describeImpactOutcome } from "./impactPreview";

describe("describeImpactOutcome", () => {
  it("reports Solar Flare duration and leaves the live state unchanged", () => {
    const state = newGame("LOCAL_2P", "LAND", "ICE", 7);
    state.phase = "PLAY";
    state.players[0].hand = [{ kind: "IMPACT", i: "SOLAR_FLARE" }];
    expect(describeImpactOutcome(state, 0, 1)).toBe("Player 2: abilities disabled through turn 2");
    expect(state.players[1].abilities.disabled_until_turn).toBeUndefined();
    expect(state.players[0].hand).toHaveLength(1);
  });

  it("reports the recipient when High-Tech redirects Meteor", () => {
    const state = newGame("LOCAL_2P", "LAND", "ICE", 7);
    state.phase = "PLAY";
    state.players[0].hand = [{ kind: "IMPACT", i: "METEOR" }];
    state.players[1].planet.slots[1] = { kind: "COLONIZE", c: "HIGH_TECH" };
    expect(describeImpactOutcome(state, 0, 1)).toMatch(/^High-Tech redirects to Player 1:/);
    expect(state.players[1].abilities.hightech_redirect_used).toBe(false);
  });
});
