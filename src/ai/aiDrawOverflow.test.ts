import { describe, expect, it } from "vitest";
import { chooseNextIntentByDifficulty } from "./basicAi";
import { newGame } from "../engine/setup";
import type { AiDifficulty } from "./aiTypes";

const difficulties: AiDifficulty[] = ["EASY", "NORMAL", "HARD"];

describe("CPU draw overflow", () => {
  it.each(difficulties)("%s discards only above the match hand cap", (difficulty) => {
    const state = newGame("VS_AI", "LAND", "WATER", 7, { handCap: 2 });
    state.players[0].hand = [
      { kind: "TERRAFORM", t: "LAND" },
      { kind: "TERRAFORM", t: "WATER" },
      { kind: "IMPACT", i: "METEOR" },
    ];

    expect(chooseNextIntentByDifficulty(state, 0, "BALANCED", difficulty)?.type).toBe("DISCARD_FROM_HAND");
    state.players[0].hand.pop();
    expect(chooseNextIntentByDifficulty(state, 0, "BALANCED", difficulty)).toEqual({ type: "DRAW_2" });
  });
});
