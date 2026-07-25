import { describe, expect, it } from "vitest";
import {
  getCapabilitiesForModel,
  parseClaudeGeneration,
  resolveClaudeCapabilities,
} from "../../open-sse/providers/capabilities.js";

describe("getCapabilitiesForModel", () => {
  const claudeSonnet5Expected = {
    contextWindow: 1000000,
    maxOutput: 128000,
    thinkingFormat: "claude-adaptive",
    reasoning: true,
    vision: true,
    search: true,
  };

  const kiroGpt56Expected = {
    contextWindow: 272000,
    maxOutput: 128000,
    thinkingFormat: "openai",
    reasoning: true,
    vision: true,
    search: true,
  };

  it("reports Kiro Claude Opus 4.8 as a 1M context model", () => {
    expect(getCapabilitiesForModel("kiro", "claude-opus-4.8").contextWindow).toBe(1000000);
    expect(getCapabilitiesForModel("kiro", "anthropic/claude-opus-4.8").contextWindow).toBe(1000000);
    expect(getCapabilitiesForModel("kiro", "claude-opus-4-8").contextWindow).toBe(1000000);
    expect(getCapabilitiesForModel("kiro", "claude-opus-4.8-thinking").contextWindow).toBe(1000000);
    expect(getCapabilitiesForModel("kiro", "claude-opus-4-8-thinking").contextWindow).toBe(1000000);
  });

  it("reports Kiro Claude Sonnet 5 as a 1M adaptive-thinking model", () => {
    expect(getCapabilitiesForModel("kiro", "claude-sonnet-5")).toMatchObject(claudeSonnet5Expected);
    expect(getCapabilitiesForModel("kiro", "anthropic/claude-sonnet-5")).toMatchObject(claudeSonnet5Expected);
    expect(getCapabilitiesForModel("kiro", "claude-sonnet-5-thinking")).toMatchObject(claudeSonnet5Expected);
    expect(getCapabilitiesForModel("kiro", "claude-sonnet-5-agentic")).toMatchObject(claudeSonnet5Expected);
    expect(getCapabilitiesForModel("kiro", "claude-sonnet-5-thinking-agentic")).toMatchObject(claudeSonnet5Expected);
  });

  // Opus 5 shipped after the 4.8 patterns were written and fell through to the generic
  // "*claude*opus*" entry, so every thinking request 400'd on the budget shape and
  // max_tokens was clamped to the 64k floor.
  it("reports Claude Opus 5 as a 1M adaptive-thinking model", () => {
    for (const model of [
      "claude-opus-5", "anthropic/claude-opus-5", "claude-opus-5-thinking",
      "claude-opus-5-agentic", "claude-opus-5-20260724",
    ]) {
      expect(getCapabilitiesForModel("github", model)).toMatchObject(claudeSonnet5Expected);
    }
  });

  it("reports Kiro GPT 5.6 models with the Kiro 272k context window", () => {
    expect(getCapabilitiesForModel("kiro", "gpt-5.6-sol")).toMatchObject(kiroGpt56Expected);
    expect(getCapabilitiesForModel("kiro", "openai/gpt-5.6-sol")).toMatchObject(kiroGpt56Expected);
    expect(getCapabilitiesForModel("kiro", "gpt-5.6-terra-thinking")).toMatchObject(kiroGpt56Expected);
    expect(getCapabilitiesForModel("kiro", "gpt-5.6-luna-agentic")).toMatchObject(kiroGpt56Expected);
    expect(getCapabilitiesForModel("kiro", "gpt-5.6-sol-thinking-agentic")).toMatchObject(kiroGpt56Expected);
  });

  // Anthropic rejects thinking.type "enabled" on 4.6+ generation models outright, so a
  // budget format turns every thinking request into a 400. Fable/Mythos are newer than
  // 4.6 and must follow the adaptive rule.
  it("reports Claude Fable / Mythos as adaptive-thinking models", () => {
    for (const provider of ["github", "claude"]) {
      expect(getCapabilitiesForModel(provider, "claude-fable-5").thinkingFormat).toBe("claude-adaptive");
      expect(getCapabilitiesForModel(provider, "claude-mythos-1").thinkingFormat).toBe("claude-adaptive");
    }
  });

  // Live provider catalogs ship claude-* variants ahead of the static model lists;
  // anything falling through to the generic "*claude*sonnet*" pattern gets the 4.5-era
  // budget format and breaks.
  it("keeps unlisted Sonnet 5 variants on the adaptive format", () => {
    expect(getCapabilitiesForModel("github", "claude-sonnet-5.1").thinkingFormat).toBe("claude-adaptive");
    expect(getCapabilitiesForModel("github", "claude-sonnet-5-preview").thinkingFormat).toBe("claude-adaptive");
  });

  // 4.5 and older stay on the budget format — they reject output_config.effort.
  it("keeps pre-4.6 Claude models on the budget format", () => {
    expect(getCapabilitiesForModel("github", "claude-haiku-4.5").thinkingFormat).toBe("claude-budget");
    expect(getCapabilitiesForModel("github", "claude-sonnet-4.5").thinkingFormat).toBe("claude-budget");
    expect(getCapabilitiesForModel("github", "claude-opus-4.5").thinkingFormat).toBe("claude-budget");
  });
});

// maxOutput is a clamp ceiling (translator/formats/claude.js, openai-to-claude.js), and
// contextWindow drives context accounting — a variant that drops to the 200k/64k floor
// is silently capped at half its real output budget. Limits verified upstream:
// "max_tokens: 999999 > 128000" / "prompt is too long: ... > 1000000 maximum".
describe("4.6+ Claude limits reach unlisted variants", () => {
  const family = { contextWindow: 1000000, maxOutput: 128000, thinkingFormat: "claude-adaptive" };

  it("gives claude-opus-4.8-fast the same limits as claude-opus-4.8", () => {
    expect(getCapabilitiesForModel("github", "claude-opus-4.8-fast")).toMatchObject(family);
    expect(getCapabilitiesForModel("github", "claude-opus-4.8")).toMatchObject(family);
  });

  it("covers variants of every 4.6+ family", () => {
    for (const model of [
      "claude-sonnet-5.1", "claude-sonnet-4.6-preview", "claude-opus-4.7-fast",
      "anthropic/claude-opus-4.6", "claude-fable-5-preview", "claude-opus-5-fast",
    ]) {
      expect(getCapabilitiesForModel("github", model)).toMatchObject(family);
    }
  });

  it("leaves 4.5 and older on the conservative floor", () => {
    for (const model of ["claude-haiku-4.5", "claude-sonnet-4.5", "claude-opus-4.5"]) {
      const caps = getCapabilitiesForModel("github", model);
      expect(caps.contextWindow).toBe(200000);
      expect(caps.maxOutput).toBe(64000);
    }
  });

  it("does not let the shared caps object leak mutations between lookups", () => {
    const first = getCapabilitiesForModel("github", "claude-opus-4.8-fast");
    first.maxOutput = 1;
    expect(getCapabilitiesForModel("github", "claude-opus-4.8").maxOutput).toBe(128000);
  });
});

// Claude capabilities come from the generation parsed out of the id rather than
// from an enumerated pattern per release. These cover the spellings providers
// actually ship, because each of them was a live 400 at some point.
describe("parseClaudeGeneration", () => {
  it("reads every spelling providers use for the generation", () => {
    expect(parseClaudeGeneration("claude-opus-4.6")).toEqual([4, 6]);          // dotted
    expect(parseClaudeGeneration("claude-opus-4-6-thinking")).toEqual([4, 6]); // dashed
    expect(parseClaudeGeneration("claude46opus")).toEqual([4, 6]);             // glued
    expect(parseClaudeGeneration("claude-4.6-opus-max")).toEqual([4, 6]);      // generation first
    expect(parseClaudeGeneration("claude-3-5-sonnet-latest")).toEqual([3, 5]); // legacy order
    expect(parseClaudeGeneration("claude-sonnet-5")).toEqual([5, 0]);          // no minor
  });

  it("does not mistake a release-date suffix for the generation", () => {
    expect(parseClaudeGeneration("claude-opus-4-20250514")).toEqual([4, 0]);
    expect(parseClaudeGeneration("claude-sonnet-4-5-20250929")).toEqual([4, 5]);
    expect(parseClaudeGeneration("claude-3-5-sonnet-20241022")).toEqual([3, 5]);
    expect(parseClaudeGeneration("claude-opus-5-20260724")).toEqual([5, 0]);
  });

  it("returns null when the id carries no generation", () => {
    expect(parseClaudeGeneration("claude-opus")).toBeNull();
  });
});

describe("resolveClaudeCapabilities", () => {
  const adaptive = m => resolveClaudeCapabilities(m).thinkingFormat;

  // Each of these resolved to the budget format before the generation was parsed:
  // the dashed and glued spellings match none of the per-version patterns, so they
  // fell through to "*claude*opus*" and 400'd on every thinking request.
  it("puts alternate spellings of 4.6+ on the adaptive format", () => {
    for (const model of [
      "claude-opus-4-6-thinking",   // Copilot / Antigravity
      "claude46opus", "claude46sonnetthinking", "claude-4.6-opus-max", // Cursor
      "anthropic/claude-sonnet-4-6", "claude-opus-4.8-fast",
    ]) {
      expect(adaptive(model), model).toBe("claude-adaptive");
    }
  });

  // The actual point of parsing: a model that does not exist yet still resolves.
  it("gives an unreleased generation the current format instead of the oldest one", () => {
    for (const model of ["claude-sonnet-6", "claude-opus-4.9", "claude-haiku-5", "claude-opus-4-10"]) {
      expect(adaptive(model), model).toBe("claude-adaptive");
    }
    // 4.10 must sort above 4.6 — compared as a tuple, not as the float 4.1.
    expect(resolveClaudeCapabilities("claude-opus-4-10").contextWindow).toBe(1000000);
  });

  it("keeps 4.5 and older on the budget format", () => {
    for (const model of [
      "claude-opus-4.5", "claude-opus-4-5-thinking", "claude-sonnet-4", "claude-opus-4.1",
      "claude-haiku-4.5", "claude-4.5-opus-high", "claude-3-5-sonnet-20241022",
    ]) {
      expect(adaptive(model), model).toBe("claude-budget");
    }
  });

  // Codename lines carry a line counter, not a generation — "claude-mythos-1" is
  // newer than "claude-opus-4.5", so the number must not be read as one.
  it("treats codename lines as the current generation", () => {
    for (const model of ["claude-fable-5", "claude-mythos-1", "anthropic/claude-fable-5"]) {
      expect(adaptive(model), model).toBe("claude-adaptive");
    }
  });

  // A non-Anthropic model served over a Claude-native endpoint matches "*claude*"
  // too. It must not inherit Anthropic's adaptive shape or its 1M/128k limits.
  it("leaves ids that merely contain claude on the floor", () => {
    const caps = getCapabilitiesForModel("xiaomi-tokenplan", "mimo-v2.5-pro-claude");
    expect(caps.thinkingFormat).toBe("claude-budget");
    expect(caps.contextWindow).toBe(200000);
  });

  it("keeps retired pre-4 ids off the adaptive format", () => {
    expect(adaptive("claude-2")).toBe("claude-budget");
    expect(adaptive("claude-instant-1.2")).toBe("claude-budget");
    expect(getCapabilitiesForModel("claude", "claude-3").reasoning).toBe(false);
  });
});
