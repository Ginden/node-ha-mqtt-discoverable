export class HaDiscoverableMqttSettings {
  /**
   * The root of the topic tree where HA is listening for messages"
   */
  discoveryPrefix: string;
  /**
   * The root of the topic tree ha-mqtt-discovery publishes its state messages
   */
  statePrefix: string;
  /**
   * The topic on which Home Assistant publishes its birth message ("online") when it starts.
   * When received, all discovery configs are re-published.
   * Default: `homeassistant/status`, Home Assistant's default birth topic.
   * Set to null to disable this behaviour.
   */
  haStatusTopic: string | null;
  /**
   * Message expiry interval in seconds for retained discovery config messages (MQTT v5).
   * Stale configs are automatically purged from the broker after this duration.
   * Set to null or Infinity to retain without expiry.
   * Default: 28 days.
   */
  configRetainExpirySeconds: number | null;
  /**
   * Publish discovery configs with Home Assistant's abbreviated top-level keys
   * (e.g. `stat_t` instead of `state_topic`) to save bandwidth.
   * Nested objects such as `device` and all values are published unchanged.
   * `generateConfig()` and the `write-config` event keep full key names.
   * Default: false.
   */
  abbreviateDiscoveryKeys?: boolean;

  constructor(
    statePrefix: string = 'hmd',
    discoveryPrefix: string = 'homeassistant',
    haStatusTopic: string | null = 'homeassistant/status',
    configRetainExpirySeconds: number | null = 28 * 24 * 60 * 60,
    abbreviateDiscoveryKeys: boolean = false,
  ) {
    this.statePrefix ??= statePrefix;
    this.discoveryPrefix ??= discoveryPrefix;
    this.haStatusTopic = haStatusTopic;
    this.configRetainExpirySeconds = configRetainExpirySeconds;
    this.abbreviateDiscoveryKeys = abbreviateDiscoveryKeys;
  }
}
