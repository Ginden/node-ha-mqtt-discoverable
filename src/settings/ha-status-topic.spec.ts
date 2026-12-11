import { EventEmitter } from 'events';
import { setImmediate } from 'timers/promises';
import { expect, suite, test, vi } from 'vitest';
import { Switch } from '../sensors/switch/switch';
import { SwitchInfo } from '../sensors/switch/switch-info';
import { HaDiscoverableManager } from './ha-discoverables-manager';
import { HaDiscoverableMqttSettings } from './ha-discoverable-mqtt-settings';

const CONFIG_TOPIC = 'homeassistant/switch/Status-Switch/config';

function setup(mqttSettings?: HaDiscoverableMqttSettings) {
  const client = Object.assign(new EventEmitter(), {
    connected: false,
    publishAsync: vi.fn(async (topic: string, payload: string, options?: unknown) => {
      void [topic, payload, options];
    }),
    subscribeAsync: vi.fn(async (topic: string, options?: unknown) => {
      void [topic, options];
      return [];
    }),
  });
  const manager = new HaDiscoverableManager(client as never, mqttSettings);
  const entity = new Switch(SwitchInfo.create({ name: 'Status Switch' }), manager);
  return { client, entity };
}

function configPublications(client: ReturnType<typeof setup>['client']) {
  return client.publishAsync.mock.calls
    .filter(([topic]) => topic === CONFIG_TOPIC)
    .map(([, payload]) => JSON.parse(payload) as Record<string, unknown>);
}

async function connect(client: ReturnType<typeof setup>['client']) {
  client.connected = true;
  client.emit('connect');
  await setImmediate();
}

function subscribedTopics(client: ReturnType<typeof setup>['client']) {
  return client.subscribeAsync.mock.calls.map(([topic]) => topic);
}

suite('Home Assistant status topic', () => {
  test('defaults to hass/status and republishes configs when Home Assistant comes online', async () => {
    const { client } = setup();
    await connect(client);
    expect(subscribedTopics(client)).toContain('hass/status');
    expect(configPublications(client)).toHaveLength(1);

    client.emit('message', 'hass/status', Buffer.from('online'), {});
    await setImmediate();

    expect(configPublications(client)).toHaveLength(2);
  });

  test('listens only on a custom status topic when one is configured', async () => {
    const { client } = setup(
      new HaDiscoverableMqttSettings('hmd', 'homeassistant', 'homeassistant/status'),
    );
    await connect(client);
    expect(subscribedTopics(client)).toContain('homeassistant/status');
    expect(subscribedTopics(client)).not.toContain('hass/status');

    client.emit('message', 'hass/status', Buffer.from('online'), {});
    await setImmediate();
    expect(configPublications(client)).toHaveLength(1);

    client.emit('message', 'homeassistant/status', Buffer.from('online'), {});
    await setImmediate();
    expect(configPublications(client)).toHaveLength(2);
  });

  test('does not subscribe to or react to any status topic when disabled with null', async () => {
    const { client } = setup(new HaDiscoverableMqttSettings('hmd', 'homeassistant', null));
    await connect(client);
    expect(subscribedTopics(client)).not.toContain('hass/status');
    expect(configPublications(client)).toHaveLength(1);

    client.emit('message', 'hass/status', Buffer.from('online'), {});
    await setImmediate();

    expect(configPublications(client)).toHaveLength(1);
  });

  test('ignores offline status messages', async () => {
    const { client } = setup();
    await connect(client);

    client.emit('message', 'hass/status', Buffer.from('offline'), {});
    await setImmediate();

    expect(configPublications(client)).toHaveLength(1);
  });

  test('requires an explicit writeConfig() to publish metadata changed after registration', async () => {
    const { client, entity } = setup();
    await connect(client);
    expect(configPublications(client)[0]).not.toHaveProperty('icon');

    entity.entity.icon = 'mdi:lightbulb';
    await setImmediate();
    expect(configPublications(client)).toHaveLength(1);

    await entity.writeConfig();

    const published = configPublications(client);
    expect(published).toHaveLength(2);
    expect(published[1]).toMatchObject({ icon: 'mdi:lightbulb' });
  });
});
