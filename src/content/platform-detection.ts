import type { PlatformDetectionResult, SupportedPlatform } from "../shared/types/platform";
import { PLATFORM_LABELS } from "../shared/types/platform";
import { platformForHostname } from "../shared/platform-matching";

export function detectPlatform(url: string, pageTitle: string): PlatformDetectionResult {
  let hostname: string;

  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return {
      platform: null,
      supported: false,
      pageTitle,
      pageUrl: url,
      message: "This page address could not be recognized.",
    };
  }

  const platform: SupportedPlatform | null = platformForHostname(hostname);

  const message = platform === null
  ? "This page is not one of the supported AI platforms."
  : platform === "chatgpt" ||
    platform === "claude" ||
    platform === "perplexity"
    ? `${PLATFORM_LABELS[platform]} identified and ready for conversation extraction.`
    : `${PLATFORM_LABELS[platform]} identified. Conversation extraction is not implemented yet.`;

  return {
    platform,
    supported: platform !== null,
    pageTitle,
    pageUrl: url,
    message,
  };
}
