import type { DestinationDefinition } from "./types";
import type { DestinationPlatform } from "../../shared/types/platform";

export const DESTINATIONS: readonly DestinationDefinition[] = [
  { id: "chatgpt", label: "ChatGPT", url: "https://chatgpt.com/" },
  { id: "claude", label: "Claude", url: "https://claude.ai/new" },
  { id: "gemini", label: "Gemini", url: "https://gemini.google.com/app" },
  { id: "perplexity", label: "Perplexity", url: "https://www.perplexity.ai/" },
  { id: "deepseek", label: "DeepSeek", url: "https://chat.deepseek.com/" },
];

export function getDestination(platform: DestinationPlatform): DestinationDefinition {
  const destination = DESTINATIONS.find((entry) => entry.id === platform);
  if (!destination) throw new Error("The selected destination is not supported.");
  return destination;
}
