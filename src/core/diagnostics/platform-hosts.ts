import type { SupportedPlatform } from "../../shared/types/platform";

const EXACT_HOSTS: Readonly<Record<string, SupportedPlatform>> = {
  "chatgpt.com": "chatgpt",
  "chat.openai.com": "chatgpt",
  "claude.ai": "claude",
  "gemini.google.com": "gemini",
  "chat.deepseek.com": "deepseek",
  "perplexity.ai": "perplexity",
  "www.perplexity.ai": "perplexity",
  "copilot.microsoft.com": "copilot",
};

export function platformForHostname(hostname: string): SupportedPlatform | null {
  return EXACT_HOSTS[hostname.trim().toLowerCase()] ?? null;
}
