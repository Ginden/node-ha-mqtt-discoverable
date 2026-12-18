import { EventEmitter } from 'events';
import { setImmediate } from 'timers/promises';
import { expect, suite, test, vi } from 'vitest';
import { DeviceInfo } from './device-info';
import { HaDiscoverableManager, HaDiscoverableMqttSettings } from './settings';
import { Climate, ClimateInfo, Siren, SirenInfo, Switch, SwitchInfo } from './sensors';
import { mqttTestContext } from './testing/mqtt-client';

/**
 * Subset of Home Assistant's `ABBREVIATIONS` (homeassistant/components/mqtt/abbreviations.py),
 * copied independently of the library table so it can act as an oracle.
 */
const HA_ABBREVIATIONS: Record<string, string> = {
  cmd_t: 'command_topic',
  dev: 'device',
  json_attr_t: 'json_attributes_topic',
  ic: 'icon',
  pl_off: 'payload_off',
  pl_on: 'payload_on',
  stat_t: 'state_topic',
  uniq_id: 'unique_id',
  val_tpl: 'value_template',
};

/** Top-level expansion as performed by Home Assistant's `_replace_abbreviations`. */
function expandLikeHomeAssistant(payload: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(payload).map(([key, value]) => [HA_ABBREVIATIONS[key] ?? key, value]),
  );
}

function setup(abbreviateDiscoveryKeys?: boolean) {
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
  const settings =
    abbreviateDiscoveryKeys === undefined
      ? undefined
      : new HaDiscoverableMqttSettings(
          'hmd',
          'homeassistant',
          'hass/status',
          null,
          abbreviateDiscoveryKeys,
        );
  return { client, manager: new HaDiscoverableManager(client as never, settings) };
}

function lampInfo() {
  return SwitchInfo.create({
    name: 'Lamp',
    uniqueId: 'lamp-1',
    icon: 'mdi:lamp',
    payloadOn: 'ON',
    payloadOff: 'OFF',
    // A value that looks like a key must not be rewritten.
    valueTemplate: '{{ value_json.state_topic }}',
    device: DeviceInfo.create({
      name: 'Desk',
      identifiers: ['desk-1'],
      manufacturer: 'Acme',
    }),
  });
}

async function publishedConfig(abbreviateDiscoveryKeys?: boolean) {
  const { client, manager } = setup(abbreviateDiscoveryKeys);
  await new Switch(lampInfo(), manager).writeConfig();
  const [[topic, payload]] = client.publishAsync.mock.calls;
  return { topic, payload };
}

suite('abbreviated discovery keys', () => {
  test('are not used by default', async () => {
    const { payload } = await publishedConfig();
    expect(Object.keys(JSON.parse(payload))).toEqual(
      expect.arrayContaining(['unique_id', 'command_topic', 'state_topic', 'device']),
    );
    expect(payload).toBe((await publishedConfig(false)).payload);
  });

  test('shorten top-level keys while leaving values and the device object intact', async () => {
    const { payload } = await publishedConfig(true);

    expect(JSON.parse(payload)).toEqual({
      component: 'switch',
      name: 'Lamp',
      uniq_id: 'lamp-1',
      ic: 'mdi:lamp',
      pl_on: 'ON',
      pl_off: 'OFF',
      val_tpl: '{{ value_json.state_topic }}',
      dev: { name: 'Desk', identifiers: ['desk-1'], manufacturer: 'Acme' },
      cmd_t: 'hmd/switch/Desk/Lamp/state/command',
      stat_t: 'hmd/switch/Desk/Lamp/state',
      json_attr_t: 'hmd/switch/Desk/Lamp/attributes',
    });
  });

  test('expand in Home Assistant to the default discovery config in fewer bytes', async () => {
    const full = await publishedConfig(false);
    const short = await publishedConfig(true);

    expect(short.topic).toBe(full.topic);
    expect(expandLikeHomeAssistant(JSON.parse(short.payload))).toEqual(JSON.parse(full.payload));
    expect(Buffer.byteLength(short.payload)).toBeLessThan(Buffer.byteLength(full.payload));
  });

  test('keep full names for options Home Assistant cannot expand from the legacy table', async () => {
    const { client, manager } = setup(true);
    await new Siren(
      SirenInfo.create({ name: 'Bell', supportDuration: true }),
      manager,
    ).writeConfig();

    const config = JSON.parse(client.publishAsync.mock.calls[0][1]);
    expect(config).toMatchObject({ support_duration: true });
    expect(config).not.toHaveProperty('sup_duration');
  });

  test('do not change the write-config event or command routing', async () => {
    const { client, manager } = setup(true);
    const lamp = new Switch(lampInfo(), manager);
    const written = vi.fn();
    const commands = vi.fn();
    lamp.on('write-config', (_entity, config) => written(config));
    lamp.on('command.string', commands);

    client.connected = true;
    client.emit('connect');
    await setImmediate();
    client.emit('message', 'hmd/switch/Desk/Lamp/state/command', Buffer.from('ON'), {});
    await setImmediate();

    expect(written).toHaveBeenCalledWith(
      expect.objectContaining({
        unique_id: 'lamp-1',
        command_topic: 'hmd/switch/Desk/Lamp/state/command',
        state_topic: 'hmd/switch/Desk/Lamp/state',
      }),
    );
    expect(commands).toHaveBeenCalledWith(
      'ON',
      lamp,
      'hmd/switch/Desk/Lamp/state/command',
      expect.anything(),
    );
  });
});

suite('state published before initial discovery', () => {
  const CONFIG = 'homeassistant/climate/Hall/config';

  function hallClimate() {
    const { client, manager } = mqttTestContext();
    const climate = new Climate(ClimateInfo.create({ name: 'Hall' }), manager);
    let settle!: { resolve: () => void; reject: (e: Error) => void };
    client.publishAsync.mockImplementationOnce(
      (topic) =>
        new Promise<void>((resolve, reject) => {
          expect(topic).toBe(CONFIG);
          settle = { resolve, reject };
        }),
    );
    const topics = () => client.publishAsync.mock.calls.map(([topic]) => topic);
    return { client, climate, settle: () => settle, topics };
  }

  test('waits for the pending discovery publication, then reaches the intended topics', async () => {
    const { climate, settle, topics } = hallClimate();

    const target = climate.setTemperature(21);
    const current = climate.setCurrentTemperature(19);
    await setImmediate();
    expect(topics()).toEqual([CONFIG]);

    settle().resolve();
    await Promise.all([target, current]);

    const [first, ...states] = topics();
    expect(first).toBe(CONFIG);
    expect(states.sort()).toEqual([
      'hmd/climate/Hall/state/current-temperature',
      'hmd/climate/Hall/state/temperature',
    ]);
  });

  test('rejects every waiting writer when discovery fails, and a later write retries', async () => {
    const { climate, settle, topics } = hallClimate();
    const error = new Error('disconnected');

    const target = climate.setTemperature(21);
    const current = climate.setCurrentTemperature(19);
    settle().reject(error);

    await expect(target).rejects.toBe(error);
    await expect(current).rejects.toBe(error);
    expect(topics()).toEqual([CONFIG]);

    await climate.setTemperature(22);
    expect(topics()).toEqual([CONFIG, CONFIG, 'hmd/climate/Hall/state/temperature']);
  });

  test('still republishes discovery on reconnect and Home Assistant birth after a success', async () => {
    const { client, climate, settle, topics } = hallClimate();
    const written = climate.setTemperature(21);
    settle().resolve();
    await written;

    client.emit('connect');
    await setImmediate();
    client.emit('message', 'homeassistant/status', Buffer.from('online'), {});
    await setImmediate();

    expect(topics().filter((topic) => topic === CONFIG)).toHaveLength(3);
  });
});

suite('startup on an already connected client', () => {
  test.each([
    { kind: 'before', settleFirst: false },
    { kind: 'after', settleFirst: true },
  ])(
    'publishes discovery once when state is written $kind the initial connect callback runs',
    async ({ settleFirst }) => {
      const { client, manager } = mqttTestContext();
      client.connected = true;
      const climate = new Climate(ClimateInfo.create({ name: 'Hall' }), manager);
      if (settleFirst) await setImmediate();

      await climate.setTemperature(21);
      await setImmediate();
      await setImmediate();

      const topics = client.publishAsync.mock.calls.map(([topic]) => topic);
      expect(topics.filter((topic) => topic === 'homeassistant/climate/Hall/config')).toHaveLength(
        1,
      );
    },
  );
});
