import { Discoverable, DiscoverableEvents } from './discoverable';
import { EntityInfo } from './entity-info';
import { MessageDetails } from './settings/message-callback';
import { HaDiscoverableManager } from './settings';
import { JsonValue } from 'type-fest';

export interface SubscriberEvents<CommandOptions, Sensor, EI extends EntityInfo>
  extends DiscoverableEvents {
  // JSON.parse succeeds in text mode. CommandOptions describes the expected shape only.
  'command.json': [
    json: CommandOptions,
    sensor: Sensor,
    topic: string,
    details: MessageDetails<EI>,
  ];
  // If isBuffer is false, this will be emitted with the string payload
  'command.string': [str: string, sensor: Sensor, topic: string, details: MessageDetails<EI>];
  // This will be emitted if the payload is not valid JSON or isBuffer is true
  'command.raw': [raw: Buffer, sensor: Sensor, topic: string, details: MessageDetails<EI>];
}

/**
 * Specialized subclass that listens to commands coming from an MQTT topic
 */
export abstract class Subscriber<
  E extends EntityInfo,
  CommandOptions extends JsonValue | unknown = unknown,
  Sensor extends Discoverable<E> = Discoverable<E>,
  Events extends SubscriberEvents<CommandOptions, Sensor, E> = SubscriberEvents<
    CommandOptions,
    Sensor,
    E
  >,
> extends Discoverable<E, Events> {
  public parseJson = true;
  public isBuffer = false;
  constructor(entityInfo: E, settings: HaDiscoverableManager) {
    super(settings, entityInfo, () => this.subscribe());
  }

  public get commandTopic(): string {
    return `${this.stateTopic}/command`;
  }

  public async subscribe() {
    const generation = this.eventGeneration;
    for (const commandTopic of new Set(this.commandTopics())) {
      if (!this.registered || generation !== this.eventGeneration) return;
      this.settings.addCommandCallback(commandTopic, this);
      this.logger.debug(`Subscribing to command topic`, { commandTopic, ...this.debugInfo() });
      await this.mqtt.subscribeAsync(commandTopic, { qos: 1 });
    }
  }

  /** @internal */
  claimedTopics(): string[] {
    return [...super.claimedTopics(), ...this.commandTopics()];
  }

  public withCommand(cb: (...args: Events['command.json']) => unknown) {
    this.on('command.json', cb);
    return this;
  }

  /** Override base config to add the command topic of this switch */
  generateConfig(): Record<string, unknown> {
    return {
      ...super.generateConfig(),
      command_topic: this.commandTopic,
    };
  }

  /** Every topic Home Assistant may send commands for this entity to. */
  protected commandTopics(): string[] {
    return [this.commandTopic];
  }

  protected publish(topic: string, payload: string | Buffer) {
    return this.mqtt.publishAsync(topic, payload);
  }
}
