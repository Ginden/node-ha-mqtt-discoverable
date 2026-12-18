import { Discoverable } from '../../discoverable';
import { DeviceTriggerInfo } from './device-trigger-info';

/**
 * Implements an MQTT Device Trigger for Home Assistant discovery
 */
export class DeviceTrigger extends Discoverable<DeviceTriggerInfo> {
  /**
   * Override to publish custom config for the device trigger
   */
  generateConfig() {
    /* TODO: original Python generate_config logic */
    return {
      ...super.generateConfig(),
      topic: this.stateTopic,
    };
  }

  /**
   * Generate a device trigger event.
   * @param payload Event payload; defaults to the configured `payload` filter so the event matches.
   */
  trigger(payload?: string | null): unknown {
    return this._state_helper(payload ?? this.entity.payload ?? null, undefined, undefined, false);
  }

  /** Triggers are transient: removal must not publish an empty trigger. */
  protected ownedStateTopics(): string[] {
    return [];
  }
}
