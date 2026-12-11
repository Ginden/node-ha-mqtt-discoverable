import { afterEach, beforeEach, expect, suite, test } from 'vitest';
import { CustomEventEmitter } from '../custom-event-emitter';
import { Switch } from '../sensors/switch/switch';
import { SwitchInfo } from '../sensors/switch/switch-info';
import { TestMqttBroker } from '../testing/mqtt-broker';
import { HaDiscoverableManager } from './ha-discoverables-manager';

const configTopic = 'homeassistant/switch/kitchen_light/config';

/** Resolves with the arguments of the next `event` emitted by `emitter`. */
function nextEvent<Events extends Record<string, unknown[]>, Name extends keyof Events & string>(
  emitter: CustomEventEmitter<Events>,
  event: Name,
): Promise<Events[Name]> {
  return new Promise((resolve) => emitter.once(event, (...args) => resolve(args)));
}

type DiscoveryConfig = {
  name: string;
  state_topic: string;
  command_topic: string;
  payload_on: string;
  payload_off: string;
};

suite('HaDiscoverableManager against a real MQTT broker', () => {
  let broker: TestMqttBroker;

  beforeEach(async () => {
    broker = await TestMqttBroker.start();
  });

  afterEach(async () => {
    await broker.close();
  });

  /** Connects the library to the broker and waits until the switch is discoverable and listening. */
  async function startSwitch() {
    const commandSubscribed = broker.subscribedTo('hmd/switch/kitchen_light/state/command');
    const manager = new HaDiscoverableManager(await broker.connect());
    const sw = new Switch(SwitchInfo.create({ name: 'kitchen_light' }), manager);
    await nextEvent(sw, 'connected');
    await commandSubscribed;
    await broker.processedPublish(configTopic);
    return { manager, sw };
  }

  async function readDiscovery(): Promise<DiscoveryConfig> {
    const ha = await broker.probe(configTopic);
    const { payload } = await ha.nextMessage(configTopic);
    return JSON.parse(payload) as DiscoveryConfig;
  }

  test('retains discovery config so Home Assistant subscribing later still receives it', async () => {
    await startSwitch();

    const ha = await broker.probe('homeassistant/#');
    const message = await ha.nextMessage(configTopic);

    expect(message.retain).toBe(true);
    expect(JSON.parse(message.payload)).toMatchObject({
      name: 'kitchen_light',
      state_topic: 'hmd/switch/kitchen_light/state',
      command_topic: 'hmd/switch/kitchen_light/state/command',
    });
  });

  test('retains the latest state on the advertised state topic', async () => {
    const { sw } = await startSwitch();
    const config = await readDiscovery();

    await sw.switchOn();
    await sw.switchOff();
    await broker.processedPublish(config.state_topic, (m) => m.payload === config.payload_off);

    const ha = await broker.probe(config.state_topic);
    const state = await ha.nextMessage(config.state_topic);
    expect(state).toEqual({
      topic: config.state_topic,
      payload: config.payload_off,
      retain: true,
    });
  });

  test('delivers commands published to the advertised command topic as parsed JSON', async () => {
    const { sw } = await startSwitch();
    const config = await readDiscovery();
    const ha = await broker.connect();

    const received = nextEvent(sw, 'command.json');
    await ha.publishAsync(config.command_topic, config.payload_on, { qos: 1 });

    const [command, sender, topic] = await received;
    expect(command).toBe('ON');
    expect(sender).toBe(sw);
    expect(topic).toBe(config.command_topic);
  });

  test('delivers non-JSON commands as raw payloads', async () => {
    const { sw } = await startSwitch();
    const config = await readDiscovery();
    const ha = await broker.connect();

    const received = nextEvent(sw, 'command.raw');
    await ha.publishAsync(config.command_topic, 'ON', { qos: 1 });

    const [raw] = await received;
    expect(raw).toEqual(Buffer.from('ON'));
  });

  test('unregistering clears retained config and state so Home Assistant removes the entity', async () => {
    const { sw } = await startSwitch();
    await sw.switchOn();
    const ha = await broker.probe(configTopic);
    await ha.nextMessage(configTopic, (m) => m.payload !== '');

    await sw.unregister();

    const removal = await ha.nextMessage(configTopic, (m) => m.payload === '');
    expect(removal.topic).toBe(configTopic);
    for (const topic of ['hmd/switch/kitchen_light/state', 'hmd/switch/kitchen_light/attributes']) {
      await broker.processedPublish(topic, (m) => m.payload === '');
    }
    expect(await broker.retainedTopics('homeassistant/#')).toEqual([]);
    expect(await broker.retainedTopics('hmd/#')).toEqual([]);
  });

  test('republishes discovery config when Home Assistant sends its birth message', async () => {
    const statusSubscribed = broker.subscribedTo('hass/status');
    await startSwitch();
    await statusSubscribed;
    const ha = await broker.probe(configTopic);
    await ha.nextMessage(configTopic);
    ha.forgetReceived();

    await ha.client.publishAsync('hass/status', 'online', { qos: 1 });

    const republished = await ha.nextMessage(configTopic);
    expect(JSON.parse(republished.payload)).toMatchObject({ name: 'kitchen_light' });
  });
});
