import {
  LIVE_TOTAL_ROUNDS_OPTIONS,
  LIVE_TURN_DURATION_OPTIONS,
  LiveSettings,
} from '@drawsomething/shared';
import type { AuthStore } from './authStore.js';

const SETTINGS_KEY = 'live_settings';
const MAX_SPECTATORS_LIMIT = 12;

export const DEFAULT_LIVE_SETTINGS: LiveSettings = {
  defaultTotalRounds: 6,
  defaultTurnDurationSec: 90,
  maxSpectators: MAX_SPECTATORS_LIMIT,
  publicMatchmakingEnabled: true,
  maintenanceMessage: '',
  activeSeasonLabel: '',
};

export function sanitizeLiveSettings(
  raw: unknown,
  base: LiveSettings = DEFAULT_LIVE_SETTINGS
): LiveSettings {
  const input =
    raw && typeof raw === 'object' ? (raw as Partial<LiveSettings>) : {};
  const next: LiveSettings = { ...base };

  if (
    typeof input.defaultTotalRounds === 'number' &&
    LIVE_TOTAL_ROUNDS_OPTIONS.includes(
      input.defaultTotalRounds as LiveSettings['defaultTotalRounds']
    )
  ) {
    next.defaultTotalRounds =
      input.defaultTotalRounds as LiveSettings['defaultTotalRounds'];
  }
  if (
    typeof input.defaultTurnDurationSec === 'number' &&
    LIVE_TURN_DURATION_OPTIONS.includes(
      input.defaultTurnDurationSec as LiveSettings['defaultTurnDurationSec']
    )
  ) {
    next.defaultTurnDurationSec =
      input.defaultTurnDurationSec as LiveSettings['defaultTurnDurationSec'];
  }
  if (typeof input.maxSpectators === 'number' && Number.isFinite(input.maxSpectators)) {
    next.maxSpectators = Math.max(
      0,
      Math.min(MAX_SPECTATORS_LIMIT, Math.floor(input.maxSpectators))
    );
  }
  if (typeof input.publicMatchmakingEnabled === 'boolean') {
    next.publicMatchmakingEnabled = input.publicMatchmakingEnabled;
  }
  if (typeof input.maintenanceMessage === 'string') {
    next.maintenanceMessage = input.maintenanceMessage.trim().slice(0, 220);
  }
  if (typeof input.activeSeasonLabel === 'string') {
    next.activeSeasonLabel = input.activeSeasonLabel.trim().slice(0, 60);
  }

  return next;
}

export class LiveSettingsStore {
  private settings: LiveSettings;

  constructor(private readonly authStore: AuthStore | null) {
    this.settings = this.load();
  }

  private load(): LiveSettings {
    const raw = this.authStore?.getAppSetting(SETTINGS_KEY);
    if (raw) {
      try {
        return sanitizeLiveSettings(JSON.parse(raw));
      } catch {
        // Corrupt setting falls back to defaults.
      }
    }
    return { ...DEFAULT_LIVE_SETTINGS };
  }

  public get(): LiveSettings {
    return { ...this.settings };
  }

  public update(patch: unknown): LiveSettings {
    this.settings = sanitizeLiveSettings(patch, this.settings);
    this.authStore?.setAppSetting(SETTINGS_KEY, JSON.stringify(this.settings));
    return this.get();
  }
}
