import { afterEach, beforeEach, expect, suite, test } from 'vitest';
import { CustomEventEmitter } from '../custom-event-emitter';
import { Switch } from '../sensors/switch/switch';
import { SwitchInfo } from '../sensors/switch/switch-info';
import { TestMqttBroker } from '../testing/mqtt-broker';
import { HaDiscoverableManager } from './ha-discoverables-manager';

const configTopic = 'homeassistant/switch/kitchen_light/config';
const defaultStateTopic = 'hmd/switch/kitchen_light/state';
const customStateTopic = 'kitchen/light/state';
const commandTopic = 'hmd/switch/kitchen_light/state/command';
const stateTopics = [
  { kind: 'default', override: undefined, expectedTopic: defaultStateTopic },
  { kind: 'custom', override: customStateTopic, expectedTopic: customStateTopic },
];

/** Resolves with the arguments of the next `event` emitted by `emitter`. */
function nextEvent<Events extends Record<string, unknown[]>, Name extends keyof Events & string>(
  emitter: CustomEventEmitter<Events>,
  event: Name,
): Promise<Events[Name]> {
  return new Promise((resolve) => emitter.once(event, (...args) => resolve(args)));
}

type DiscoveryConfig = {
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

  /** Connects the library to the broker and waits for the switch's discovery publication. */
  async function startSwitch(stateTopic?: string) {
    const commandSubscribed = broker.subscribedTo(commandTopic);
    const manager = new HaDiscoverableManager(await broker.connect());
    const sw = new Switch(SwitchInfo.create({ name: 'kitchen_light', stateTopic }), manager);
    await nextEvent(sw, 'connected');
    await broker.processedPublish(configTopic);
    return { sw, commandSubscribed };
  }

  async function readDiscovery(): Promise<DiscoveryConfig> {
    const ha = await broker.probe(configTopic);
    const { payload } = await ha.nextMessage(configTopic);
    return JSON.parse(payload) as DiscoveryConfig;
  }

  test.each(stateTopics)(
    'retains discovery with the $kind state topic',
    async ({ override, expectedTopic }) => {
      await startSwitch(override);

      const ha = await broker.probe('homeassistant/#');
      const message = await ha.nextMessage(configTopic);

      expect(message.retain).toBe(true);
      expect(JSON.parse(message.payload)).toMatchObject({
        name: 'kitchen_light',
        state_topic: expectedTopic,
        command_topic: commandTopic,
      });
    },
  );

  test.each(stateTopics)(
    'retains the latest state on the $kind state topic',
    async ({ override, expectedTopic }) => {
      const { sw } = await startSwitch(override);
      const config = await readDiscovery();

      await sw.switchOn();
      await sw.switchOff();
      await broker.processedPublish(expectedTopic, (m) => m.payload === config.payload_off);

      const ha = await broker.probe(expectedTopic);
      const state = await ha.nextMessage(expectedTopic);
      expect(state).toEqual({
        topic: expectedTopic,
        payload: config.payload_off,
        retain: true,
      });
      expect(await broker.retainedTopics('hmd/#')).toEqual(override ? [] : [defaultStateTopic]);
    },
  );

  test.each(stateTopics)(
    'routes JSON commands with the $kind state topic',
    async ({ override }) => {
      const { sw, commandSubscribed } = await startSwitch(override);
      const config = await readDiscovery();
      expect(config.command_topic).toBe(commandTopic);
      await commandSubscribed;
      const ha = await broker.connect();

      const received = nextEvent(sw, 'command.json');
      await ha.publishAsync(config.command_topic, config.payload_on, { qos: 1 });

      const [command, sender, topic] = await received;
      expect(command).toBe('ON');
      expect(sender).toBe(sw);
      expect(topic).toBe(config.command_topic);
    },
  );

  test('delivers non-JSON commands as raw payloads', async () => {
    const { sw, commandSubscribed } = await startSwitch();
    await commandSubscribed;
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
    for (const topic of [defaultStateTopic, 'hmd/switch/kitchen_light/attributes']) {
      await broker.processedPublish(topic, (m) => m.payload === '');
    }
    expect(await broker.retainedTopics('homeassistant/#')).toEqual([]);
    expect(await broker.retainedTopics('hmd/#')).toEqual([]);
  });

  test('unregistering clears custom state and preserves any retained default state', async () => {
    const ha = await broker.connect();
    await ha.publishAsync(defaultStateTopic, 'previous state', { retain: true, qos: 1 });
    const { sw } = await startSwitch(customStateTopic);
    await sw.switchOn();
    await broker.processedPublish(customStateTopic, (m) => m.payload !== '');

    await sw.unregister();

    await broker.processedPublish(configTopic, (m) => m.payload === '' && m.retain);
    await broker.processedPublish(customStateTopic, (m) => m.payload === '' && m.retain);
    expect(await broker.retainedTopics('homeassistant/#')).toEqual([]);
    expect(await broker.retainedTopics(customStateTopic)).toEqual([]);
    const probe = await broker.probe(defaultStateTopic);
    expect(await probe.nextMessage(defaultStateTopic)).toMatchObject({
      payload: 'previous state',
      retain: true,
    });
  });

  test('republishes discovery config when Home Assistant sends its birth message', async () => {
    const statusSubscribed = broker.subscribedTo('homeassistant/status');
    await startSwitch();
    await statusSubscribed;
    const ha = await broker.probe(configTopic);
    await ha.nextMessage(configTopic);
    ha.forgetReceived();

    await ha.client.publishAsync('homeassistant/status', 'online', { qos: 1 });

    const republished = await ha.nextMessage(configTopic);
    expect(JSON.parse(republished.payload)).toMatchObject({ name: 'kitchen_light' });
  });
});
