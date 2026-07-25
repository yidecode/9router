// Locks edge cases flagged in docs 11 §1/§4 that were only covered indirectly.
import { describe, it, expect } from "vitest";
import { normalizeClaudePassthrough } from "../../open-sse/translator/formats/claude.js";
import { parseDataUri, encodeDataUri } from "../../open-sse/translator/concerns/image.js";

describe("normalizeClaudePassthrough — haiku adaptive thinking (docs 11 §1)", () => {
  it("downgrades adaptive thinking to enabled+budget for haiku models", () => {
    const out = normalizeClaudePassthrough({ thinking: { type: "adaptive" } }, "claude-haiku-4-5");
    expect(out.thinking).toEqual({ type: "enabled", budget_tokens: 10000 });
  });

  it("keeps adaptive thinking for sonnet/opus", () => {
    const out = normalizeClaudePassthrough({ thinking: { type: "adaptive" } }, "claude-sonnet-4-6");
    expect(out.thinking).toEqual({ type: "adaptive" });
  });

  it("hoists mid-conversation system messages into top-level system", () => {
    const out = normalizeClaudePassthrough({
      messages: [
        { role: "user", content: "hi" },
        { role: "system", content: "be brief" },
      ],
    });
    expect(out.system).toEqual([{ type: "text", text: "be brief" }]);
    expect(out.messages.every((m) => m.role !== "system")).toBe(true);
  });
});

// Which models take adaptive thinking is now decided by capabilities.js for both
// the passthrough and the translated path. The local /haiku/i test this replaced
// only downgraded Haiku, so a native-format client could send adaptive to any
// other pre-4.6 model and get Anthropic's 400 back.
describe("normalizeClaudePassthrough — adaptive thinking by generation", () => {
  const downgraded = { type: "enabled", budget_tokens: 10000 };

  it("downgrades adaptive on pre-4.6 models that are not haiku", () => {
    for (const model of ["claude-sonnet-4", "claude-opus-4.1", "claude-opus-4-5-thinking"]) {
      const out = normalizeClaudePassthrough({ thinking: { type: "adaptive" } }, model);
      expect(out.thinking, model).toEqual(downgraded);
    }
  });

  it("strips output_config.effort alongside the downgrade, keeping other fields", () => {
    const out = normalizeClaudePassthrough(
      { thinking: { type: "adaptive" }, output_config: { effort: "high", verbosity: "low" } },
      "claude-sonnet-4.5",
    );
    expect(out.output_config).toEqual({ verbosity: "low" });
  });

  it("keeps adaptive on 4.6+ regardless of how the id spells the generation", () => {
    for (const model of ["claude-opus-4-6-thinking", "claude46opus", "claude-opus-5", "claude-fable-5"]) {
      const out = normalizeClaudePassthrough(
        { thinking: { type: "adaptive" }, output_config: { effort: "high" } },
        model,
      );
      expect(out.thinking, model).toEqual({ type: "adaptive" });
      expect(out.output_config, model).toEqual({ effort: "high" });
    }
  });

  // Other anthropic-compatible upstreams reach this function too; their bodies
  // are the client's to shape, not ours.
  it("leaves non-Claude ids untouched", () => {
    for (const model of ["deepseek-chat", "mimo-v2.5-pro-claude", ""]) {
      const out = normalizeClaudePassthrough({ thinking: { type: "adaptive" } }, model);
      expect(out.thinking, model).toEqual({ type: "adaptive" });
    }
  });
});

describe("parseDataUri / encodeDataUri (docs 11 §4)", () => {
  it("parses a base64 data uri", () => {
    expect(parseDataUri("data:image/png;base64,AAAB")).toEqual({ mimeType: "image/png", base64: "AAAB" });
  });

  it("tolerates newlines inside base64 payload", () => {
    expect(parseDataUri("data:image/jpeg;base64,AA\nBB")?.base64).toBe("AA\nBB");
  });

  it("returns null for http urls and non-strings", () => {
    expect(parseDataUri("https://x/y.png")).toBeNull();
    expect(parseDataUri(null)).toBeNull();
  });

  it("encode/parse roundtrip", () => {
    const uri = encodeDataUri("image/webp", "ZZZ");
    expect(parseDataUri(uri)).toEqual({ mimeType: "image/webp", base64: "ZZZ" });
  });
});
