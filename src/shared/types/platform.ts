export type SupportedPlatform = "chatgpt" | "claude" | "gemini" | "deepseek" | "perplexity" | "copilot";

export type DestinationPlatform = "chatgpt" | "claude" | "gemini" | "perplexity" | "deepseek";

export interface PlatformDetectionResult {
  platform: SupportedPlatform | null;
  supported: boolean;
  pageTitle: string;
  pageUrl: string;
  message: string;
}

export const PLATFORM_LABELS: Record<SupportedPlatform, string> = {
  chatgpt: "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
  deepseek: "DeepSeek",
  perplexity: "Perplexity",
  copilot: "Microsoft Copilot",
};
