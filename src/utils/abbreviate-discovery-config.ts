import { CONFIGURATION_KEY_NAMES, HA_ABBREVIATED_DISCOVERY_KEYS } from './configuration-keys';

const ABBREVIATIONS: ReadonlyMap<string, string> = new Map(
  HA_ABBREVIATED_DISCOVERY_KEYS.map((key) => [key, CONFIGURATION_KEY_NAMES[key]]),
);

/**
 * Replaces top-level discovery keys with abbreviations Home Assistant expands back.
 * Values, including nested objects such as `device`, are left untouched.
 */
export function abbreviateDiscoveryConfig(config: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(config).map(([key, value]) => [ABBREVIATIONS.get(key) ?? key, value]),
  );
}
