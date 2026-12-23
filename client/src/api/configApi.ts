export interface PublicAppConfig {
  publicMatchmakingEnabled: boolean;
  maintenanceMessage: string;
  activeSeasonLabel: string;
}

export const DEFAULT_PUBLIC_APP_CONFIG: PublicAppConfig = {
  publicMatchmakingEnabled: true,
  maintenanceMessage: '',
  activeSeasonLabel: '',
};

export async function fetchPublicAppConfig(): Promise<PublicAppConfig> {
  try {
    const response = await fetch('/api/config', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!response.ok) return DEFAULT_PUBLIC_APP_CONFIG;
    const data = (await response.json()) as {
      publicMatchmakingEnabled?: boolean;
      maintenanceMessage?: string;
      activeSeasonLabel?: string;
    };
    return {
      publicMatchmakingEnabled: data.publicMatchmakingEnabled !== false,
      maintenanceMessage:
        typeof data.maintenanceMessage === 'string'
          ? data.maintenanceMessage
          : '',
      activeSeasonLabel:
        typeof data.activeSeasonLabel === 'string'
          ? data.activeSeasonLabel
          : '',
    };
  } catch {
    return DEFAULT_PUBLIC_APP_CONFIG;
  }
}
