/**
 * The demo chat's model choice. Pure: building a provider model makes no
 * network call, so no key is ever used here.
 */

import { describe, expect, it } from "vitest";
import { demoModel } from "../src/chat-model.js";
import {
  DEFAULT_ANTHROPIC_MODEL,
  DEFAULT_OPENAI_MODEL,
  selectChatModel,
} from "../src/chat-provider.js";

const idOf = (model: unknown): string => (model as { modelId: string }).modelId;
const providerOf = (model: unknown): string => (model as { provider: string }).provider;

describe("selectChatModel", () => {
  it("keeps the scripted model without an API key (empty values count as unset)", () => {
    for (const env of [{}, { ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "  " }]) {
      const choice = selectChatModel(env);
      expect(choice.provider).toBe("demo");
      expect(choice.model).toBe(demoModel);
    }
  });

  it("uses Anthropic when ANTHROPIC_API_KEY is set, also when both keys are", () => {
    for (const env of [
      { ANTHROPIC_API_KEY: "test-key" },
      { ANTHROPIC_API_KEY: "test-key", OPENAI_API_KEY: "other" },
    ]) {
      const choice = selectChatModel(env);
      expect(choice).toMatchObject({ provider: "anthropic", modelId: DEFAULT_ANTHROPIC_MODEL });
      expect(idOf(choice.model)).toBe(DEFAULT_ANTHROPIC_MODEL);
      expect(providerOf(choice.model)).toContain("anthropic");
    }
  });

  it("uses OpenAI when only OPENAI_API_KEY is set, and CHAT_MODEL overrides the id", () => {
    const choice = selectChatModel({ OPENAI_API_KEY: "test-key" });
    expect(choice).toMatchObject({ provider: "openai", modelId: DEFAULT_OPENAI_MODEL });
    expect(providerOf(choice.model)).toContain("openai");
    const custom = selectChatModel({ OPENAI_API_KEY: "test-key", CHAT_MODEL: "gpt-5.4-mini" });
    expect(idOf(custom.model)).toBe("gpt-5.4-mini");
  });
});
