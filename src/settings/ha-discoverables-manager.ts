import { MqttClient, OnMessageCallback } from 'mqtt';
import { setImmediate } from 'timers/promises';
import { DiscoverableLogger, noopLogger } from './discoverable-logger';
import { HaDiscoverableMqttSettings } from './ha-discoverable-mqtt-settings';
import { HaDiscoverableGlobalSettingsProperties } from './ha-discoverable-global-settings-properties';
import type { Discoverable } from '../discoverable';
import type { EntityInfo } from '../entity-info';
import { Subscriber } from '../subscriber';
import { TopicCollisionError } from './topic-collision-error';

/**
 * This class manages everything related to the discoverable entities.
 */
export class HaDiscoverableManager {
  /**
   * Creates a new instance of the HaDiscoverableManager from properties.
   */
  static withSettings(properties: HaDiscoverableGlobalSettingsProperties): HaDiscoverableManager {
    return new HaDiscoverableManager(
      properties.client,
      properties.mqttSettings,
      properties.manualAvailability,
      properties.logger ?? noopLogger,
    );
  }

  private discoverables: Set<Discoverable<EntityInfo>> = new Set();
  readonly client: MqttClient;
  readonly mqttSettings: HaDiscoverableMqttSettings;
  readonly manualAvailability: boolean;
  readonly logger: DiscoverableLogger;

  private connectCallbacks: Set<(client: MqttClient) => unknown> = new Set();
  private commandCallbacks: Map<string, { subscriber: Subscriber<EntityInfo> }> = new Map();

  constructor(
    client: MqttClient,
    mqttSettings = new HaDiscoverableMqttSettings(),
    manualAvailability: boolean = false,
    logger: DiscoverableLogger = noopLogger,
  ) {
    this.client = client;
    this.mqttSettings = mqttSettings ?? new HaDiscoverableMqttSettings();
    this.manualAvailability = manualAvailability;
    this.logger = logger;
    this.client.on('connect', () => {
      for (const callback of this.connectCallbacks) {
        Promise.resolve()
          .then(() => callback(this.client))
          .catch((e) => this.client.emit('error', e));
      }
    });
    this.client.on('message', this.messageCallback);
    this.addConnectCallback(() => {
      this.logger.info(`HaDiscoverableManager connected to MQTT broker`);
    });
    if (this.mqttSettings.haStatusTopic) {
      this.addConnectCallback((client) => client.subscribeAsync(this.mqttSettings.haStatusTopic!));
    }
  }

  /**
   * This method adds a message callback to the manager
   * Internally, our message callback listens to all messages, and ignores the ones that are not registered.
   * @internal
   */
  addCommandCallback<T extends Subscriber<EntityInfo>>(topic: string, subscriber: T) {
    const owner = this.commandCallbacks.get(topic)?.subscriber;
    if (owner && owner !== subscriber) {
      throw new TopicCollisionError(topic, owner.entity.name, subscriber.entity.name);
    }
    this.commandCallbacks.set(topic, { subscriber });
  }

  /**
   * This method adds a connect callback to the manager
   * It will be called when the client connects to the broker.
   * If already connected, it also runs immediately unless runImmediately is false.
   * Errors are emitted on the client. The returned function removes the callback.
   * This is not an elegant solution, but async constructors don't exist in JS.
   */
  addConnectCallback(callback: (client: MqttClient) => unknown, runImmediately = true) {
    this.connectCallbacks.add(callback);
    if (runImmediately && this.client.connected) {
      setImmediate(this.client)
        .then(callback)
        .catch((e) => this.client.emit('error', e));
    }
    return () => this.connectCallbacks.delete(callback);
  }

  /** @internal */
  unregister(discoverable: Discoverable<EntityInfo>) {
    this.discoverables.delete(discoverable);
    for (const [topic, { subscriber }] of this.commandCallbacks) {
      if (subscriber === discoverable) this.commandCallbacks.delete(topic);
    }
  }

  /**
   * This method registers a discoverable entity.
   * It's called in `Discoverable` constructor, and not intended to be called by the user.
   * @internal
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  register(discoverable: Discoverable<EntityInfo, any>) {
    // Refuse before publishing anything, so the entity that owns the topic keeps working.
    const claimed = new Set(discoverable.claimedTopics());
    for (const other of this.discoverables) {
      if (other === discoverable) continue;
      const topic = other.claimedTopics().find((t) => claimed.has(t));
      if (topic) throw new TopicCollisionError(topic, other.entity.name, discoverable.entity.name);
    }
    this.discoverables.add(discoverable);
  }

  /**
   * Get all currently registered discoverable entities
   */
  getEntities(): Discoverable<EntityInfo>[] {
    return Array.from(this.discoverables);
  }

  /**
   * Delete all discoverable from Home Assistant
   * You need to call this method before disconnecting from the broker.
   * `AggregateError` will be thrown if any of the unregistering fails.
   */
  async unregisterAll() {
    this.logger.debug(`Unregistering all discoverables...`);
    const aggregateErrors: Error[] = [];
    for (const discoverable of this.discoverables) {
      try {
        await discoverable.unregister();
      } catch (e) {
        aggregateErrors.push(e as Error);
      }
    }
    if (aggregateErrors.length > 0) {
      throw new AggregateError(aggregateErrors);
    }
  }

  protected readonly messageCallback: OnMessageCallback = (topic, payload, packet) => {
    if (this.mqttSettings.haStatusTopic && topic === this.mqttSettings.haStatusTopic) {
      if (payload.toString('utf8') === 'online') {
        this.logger.info('Home Assistant came online, re-publishing all discovery configs');
        for (const discoverable of this.discoverables) {
          discoverable.writeConfig().catch((e) => this.client.emit('error', e));
        }
      }
      return;
    }
    const data = this.commandCallbacks.get(topic);
    if (!data) {
      this.logger.debug(`Received message on topic ${topic}, but no callback registered`);
      return;
    }
    const { subscriber } = data;
    this.logger.debug(
      `Received message on topic ${topic} for subscriber ${subscriber.constructor.name}`,
    );

    const details = {
      raw: payload,
      client: this.client,
      entity: subscriber.entity,
      packet: packet,
    };

    if (!subscriber.isBuffer) {
      const str = payload.toString('utf8');

      subscriber.emitVoid('command.string', str, subscriber, topic, details);
      this.logger.debug(`Emitting command.string from ${topic} for ${subscriber.constructor.name}`);
      if (subscriber.parseJson) {
        try {
          const parsed = JSON.parse(str);
          subscriber.emitVoid('command.json', parsed, subscriber, topic, details);
          this.logger.debug(
            `Emitting command.json from ${topic} for ${subscriber.constructor.name}`,
          );
        } catch {
          subscriber.emitVoid('command.raw', payload, subscriber, topic, details);
          // The parse error quotes the payload, which can be a secret (e.g. a password).
          this.logger.warn(
            `Emitting command.raw from ${topic} (invalid JSON) for ${subscriber.constructor.name}. If this occurs often, consider setting parseJson to false.`,
            { bytes: payload.length },
          );
        }
      }
    } else {
      subscriber.emitVoid('command.raw', payload, subscriber, topic, details);
      this.logger.debug(`Emitting command.raw from ${topic}`);
    }
  };
}
