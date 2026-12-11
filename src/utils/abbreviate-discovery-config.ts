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
    Object.entries(config).map(([key, value]) => {
      const short = ABBREVIATIONS.get(key);
      // A custom entity may already supply the abbreviated key.
      return [short && !Object.hasOwn(config, short) ? short : key, value];
    }),
  );
}
