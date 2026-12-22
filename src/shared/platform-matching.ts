import type { SupportedPlatform } from "./types/platform";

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

/** Maps only approved hosts; ChatGPT subdomains are explicitly allowed for its app routes. */
export function platformForHostname(hostname: string): SupportedPlatform | null {
  const normalized = hostname.trim().toLowerCase().replace(/\.$/, "");
  const exact = EXACT_HOSTS[normalized];
  if (exact) return exact;
  if (normalized.endsWith(".chatgpt.com")) return "chatgpt";
  return null;
}
