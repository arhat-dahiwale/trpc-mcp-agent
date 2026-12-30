/**
 * Which model the demo chat talks to. With ANTHROPIC_API_KEY (preferred) or
 * OPENAI_API_KEY in the environment, a real model; CHAT_MODEL overrides its
 * id. Without either key, the scripted demo model, which needs no key and no
 * network.
 *
 * Default ids are taken from the installed type unions: `AnthropicModelId`
 * in @ai-sdk/anthropic 4.0.95 has "claude-haiku-4-5", and
 * `OpenAIResponsesModelId` in @ai-sdk/openai 4.0.107 has "gpt-5-mini". Both
 * packages use @ai-sdk/provider 4.0.35 and provider-utils 5.0.73, the same
 * versions as ai 7.0.161.
 */

import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { demoModel } from "./chat-model.js";

export const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-4-5";
export const DEFAULT_OPENAI_MODEL = "gpt-5-mini";

export interface ChatModelChoice {
  model: LanguageModel;
  provider: "anthropic" | "openai" | "demo";
  modelId: string;
}

export function selectChatModel(env: NodeJS.ProcessEnv = process.env): ChatModelChoice {
  const value = (name: string): string | undefined => {
    const raw = env[name]?.trim();
    return raw === undefined || raw === "" ? undefined : raw;
  };
  const override = value("CHAT_MODEL");
  const anthropicKey = value("ANTHROPIC_API_KEY");
  if (anthropicKey !== undefined) {
    const modelId = override ?? DEFAULT_ANTHROPIC_MODEL;
    return {
      model: createAnthropic({ apiKey: anthropicKey })(modelId),
      provider: "anthropic",
      modelId,
    };
  }
  const openaiKey = value("OPENAI_API_KEY");
  if (openaiKey !== undefined) {
    const modelId = override ?? DEFAULT_OPENAI_MODEL;
    return { model: createOpenAI({ apiKey: openaiKey })(modelId), provider: "openai", modelId };
  }
  return { model: demoModel, provider: "demo", modelId: demoModel.modelId };
}
