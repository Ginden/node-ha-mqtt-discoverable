import { EntityInfo } from './entity-info';
import { HaDiscoverableManager } from './settings/ha-discoverables-manager';
import { MqttClient } from 'mqtt';
import { assert } from 'tsafe';
import { cleanString } from './utils/clean-string';
import { abbreviateDiscoveryConfig } from './utils/abbreviate-discovery-config';
import { CustomEventEmitter } from './custom-event-emitter';

export type DiscoverableEvents = {
  connected: [Discoverable<EntityInfo>];
  'write-config': [Discoverable<EntityInfo>, config: Record<string, unknown>];
  error: [Error];
};

/**
 * Base class for making MQTT discoverable objects
 */
export abstract class Discoverable<
  E extends EntityInfo,
  Events extends DiscoverableEvents = DiscoverableEvents,
> extends CustomEventEmitter<Events> {
  public readonly entity: E;
  /**
   * Whether the broker retains feedback published by this entity. Independent of Home
   * Assistant's `retain` discovery option, which only applies to the commands it publishes.
   */
  public retainState = true;
  protected readonly settings: HaDiscoverableManager;
  protected entityTopic: string;
  protected configTopic: string;
  /** Effective state topic: the entity's explicit `state_topic`, or the generated default. */
  protected stateTopic: string;
  /** State topic generated from the prefix, device and entity names. */
  protected generatedStateTopic: string;
  protected attributesTopic: string;
  protected availabilityTopic?: string;
  protected wroteConfiguration: boolean = false;
  /** Discovery publication in flight; state writers wait for it instead of racing ahead. */
  private pendingConfiguration?: Promise<unknown>;

  private detach?: () => void;
  private removing = false;
  private clearedRetainedStateTopic?: string;
  /** Topics this entity has written retained feedback to, cleared on removal. */
  private readonly retainedStateTopics = new Set<string>();

  constructor(
    settings: HaDiscoverableManager,
    entityInfo: E,
    private readonly onConnect?: (client: MqttClient) => void,
  ) {
    super({
      captureRejections: true,
    });
    this.entity = entityInfo;
    this.settings = settings;
    this.initTopics();
    this.attach(true);
  }

  protected get registered() {
    return !!this.detach && !this.removing;
  }

  protected get mqtt() {
    return this.settings.client;
  }

  protected get logger() {
    return this.settings.logger;
  }

  /**
   * Register the entity within Home Assistant
   */
  public async register() {
    if (this.detach) {
      await this.writeConfig();
      return;
    }
    const connected = this.mqtt.connected;
    const detach = this.attach(false);
    try {
      await this.writeConfig();
      if (connected && this.detach === detach) await this.onConnect?.(this.mqtt);
    } catch (error) {
      detach();
      throw error;
    }
  }

  /**
   * Unregister the entity from Home Assistant. Clears the retained discovery config, attributes,
   * availability, the entity's own state channels and every topic it wrote retained feedback to.
   */
  public async unregister() {
    const detach = this.detach;
    if (!detach) return;
    this.removing = true;
    try {
      const topics = new Set(
        [
          this.configTopic,
          ...this.ownedStateTopics(),
          ...this.retainedStateTopics,
          this.attributesTopic,
          this.availabilityTopic,
        ].filter((topic) => topic !== undefined),
      );
      for (const topic of topics) {
        await this.mqtt.publishAsync(topic, '', { retain: true });
        this.retainedStateTopics.delete(topic);
      }
      detach();
    } finally {
      this.removing = false;
    }
  }

  /**
   * Topics only this entity may use while registered.
   * @internal
   */
  claimedTopics(): string[] {
    return [this.configTopic];
  }

  /**
   * Writes the configuration to the MQTT broker
   */
  async writeConfig() {
    if (!this.registered) return;
    const write = this.publishConfig();
    this.pendingConfiguration = write;
    try {
      return await write;
    } finally {
      if (this.pendingConfiguration === write) this.pendingConfiguration = undefined;
    }
  }

  async setAttributes(attributes: Record<string, unknown>) {
    const attributesTopic = this.attributesTopic;
    assert(attributesTopic, 'Attributes topic not set');
    this.logger.debug('Writing attributes', {
      ...this.debugInfo(),
      attributesTopic,
      attributes,
    });

    return this._state_helper(JSON.stringify(attributes), attributesTopic, null, true);
  }

  /**
   * This method will throw an error if the availability topic is not set
   * @param available
   */
  async setAvailability(available: boolean) {
    assert(this.availabilityTopic, 'Availability topic not set');
    this.logger.debug('Writing availability', {
      ...this.debugInfo(),
      available,
    });
    return this._state_helper(available ? 'online' : 'offline', this.availabilityTopic, null, true);
  }

  protected generateConfig(): Record<string, unknown> {
    const config = this.entity.modelDump();
    const topics = {
      state_topic: this.stateTopic,
      json_attributes_topic: this.attributesTopic,
      ...(this.availabilityTopic ? { availability_topic: this.availabilityTopic } : {}),
    };

    return {
      ...config,
      ...topics,
    };
  }

  /**
   * Publish a reading to the state topic. Before the first unretained reading, clears a reading
   * retained under an earlier policy, which a new subscriber would otherwise receive as fresh.
   */
  protected async publishReading(state: string | number) {
    if (!this.retainState && this.clearedRetainedStateTopic !== this.stateTopic) {
      await this._state_helper('', this.stateTopic, null, true);
      this.clearedRetainedStateTopic = this.stateTopic;
    }
    return this._state_helper(state);
  }

  protected async _state_helper(
    // FIXME: this type is wrong
    state: string | number | null | Buffer = null,
    topic: string | null = null,
    last_reset: string | null = null,
    retain: boolean = this.retainState,
  ) {
    if (!this.wroteConfiguration) {
      this.logger.debug('Writing sensor configuration', this.debugInfo());
      await (this.pendingConfiguration ?? this.writeConfig());
    }
    if (!topic) {
      this.logger.debug('No topic provided, using state topic', this.debugInfo());
      topic = this.stateTopic;
    }
    if (last_reset) {
      state = JSON.stringify({ state, last_reset });
    }
    assert(topic, 'Topic is required');
    const payload = state instanceof Uint8Array ? state : String(state);
    // State can be a secret (e.g. password-mode text), so only its size is logged.
    const metadata = { bytes: Buffer.byteLength(payload), retain, ...this.debugInfo() };
    this.logger.debug(`Publishing message to topic ${topic}`, metadata);
    try {
      const ret = await this.mqtt.publishAsync(topic, payload, { retain });
      if (retain && payload.length > 0) this.retainedStateTopics.add(topic);
      return ret;
    } catch (e) {
      this.logger.warn(`Failed to publish message to topic ${topic}: ${e}`, metadata);
      throw e;
    }
  }

  /**
   * Topics holding retained feedback that belongs to this entity even before it writes them,
   * for example after a restart. Transient entities such as events own none.
   */
  protected ownedStateTopics(): string[] {
    return [this.stateTopic];
  }

  protected initTopics() {
    this.entityTopic = `${this.entity.component}`;
    if (this.entity.device) {
      this.entityTopic += `/${cleanString(this.entity.device.name)}`;
    }
    this.entityTopic += `/${cleanString(this.entity.name)}`;

    this.configTopic = `${this.settings.mqttSettings.discoveryPrefix}/${this.entityTopic}/config`;
    this.generatedStateTopic = `${this.settings.mqttSettings.statePrefix}/${this.entityTopic}/state`;
    const explicitStateTopic = this.entity.modelDump().state_topic;
    this.stateTopic =
      typeof explicitStateTopic === 'string' ? explicitStateTopic : this.generatedStateTopic;
    this.attributesTopic = `${this.settings.mqttSettings.statePrefix}/${this.entityTopic}/attributes`;
    if (this.settings.manualAvailability) {
      this.availabilityTopic = `${this.settings.mqttSettings.statePrefix}/${this.entityTopic}/availability`;
    }
  }

  protected debugInfo() {
    return {
      type: this.constructor.name,
    };
  }

  private async publishConfig() {
    const generation = this.eventGeneration;
    try {
      const configMessage = this.generateConfig();
      const configTopic = this.configTopic;

      // The config can carry secrets (e.g. an alarm code), so only delivery metadata is logged.
      this.logger.debug('Writing configuration', { ...this.debugInfo(), configTopic });

      assert(configTopic, 'Config topic not set');
      const { configRetainExpirySeconds, abbreviateDiscoveryKeys } = this.settings.mqttSettings;
      const payload = abbreviateDiscoveryKeys
        ? abbreviateDiscoveryConfig(configMessage)
        : configMessage;
      const ret = await this.mqtt.publishAsync(configTopic, JSON.stringify(payload), {
        retain: true,
        ...(configRetainExpirySeconds != null && Number.isFinite(configRetainExpirySeconds)
          ? { properties: { messageExpiryInterval: configRetainExpirySeconds } }
          : {}),
      });
      this.wroteConfiguration = true;
      if (generation === this.eventGeneration) this.emitVoid('write-config', this, configMessage);
      return ret;
    } catch (e) {
      this.wroteConfiguration = false;
      this.logger.warn(`Failed to write configuration: ${e}`, {
        ...this.debugInfo(),
        configTopic: this.configTopic,
      });
      throw e;
    }
  }

  private attach(runImmediately: boolean) {
    const generation = this.eventGeneration;
    const active = () => this.registered && generation === this.eventGeneration;
    this.settings.register(this);
    // A state write may start discovery before the deferred initial run; reuse that write.
    let initialRun = runImmediately && this.mqtt.connected;
    const removeConfig = this.settings.addConnectCallback(async () => {
      if (!active()) return;
      const reuse = initialRun && (this.pendingConfiguration || this.wroteConfiguration);
      initialRun = false;
      await (reuse ? this.pendingConfiguration : this.writeConfig());
      if (active()) this.emitVoid('connected', this);
    }, runImmediately);
    const removeSubscription =
      this.onConnect &&
      this.settings.addConnectCallback((client) => {
        if (active()) return this.onConnect?.(client);
      }, runImmediately);
    this.detach = () => {
      if (generation !== this.eventGeneration) return;
      // Invalidate queued events and callbacks even if register() runs in the same tick.
      this.eventGeneration++;
      removeConfig();
      removeSubscription?.();
      this.settings.unregister(this);
      this.detach = undefined;
    };
    return this.detach;
  }
}
