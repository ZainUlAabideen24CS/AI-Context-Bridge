import type { SupportedPlatform } from "../../shared/types/platform";
import type { PlatformAdapter } from "./platform-adapter";

export class AdapterRegistry {
  private readonly adapters: readonly PlatformAdapter[];

  constructor(adapters: readonly PlatformAdapter[]) {
    const ids = adapters.map((adapter) => adapter.platform);
    if (new Set(ids).size !== ids.length) throw new Error("An extraction adapter is registered more than once.");
    this.adapters = [...adapters];
  }

  findByUrl(value: string): PlatformAdapter | null {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return null;
    }
    return this.adapters.find((adapter) => adapter.matches(url)) ?? null;
  }

  findByPlatform(platform: SupportedPlatform): PlatformAdapter | null {
    return this.adapters.find((adapter) => adapter.platform === platform) ?? null;
  }
}
