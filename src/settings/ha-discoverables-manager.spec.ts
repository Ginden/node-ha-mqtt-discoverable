import { mqttTestContext } from '../testing/mqtt-client';
import { Fan } from '../sensors/fan/fan';
import { FanInfo } from '../sensors/fan/fan-info';
import { EventEmitter } from 'events';
import { setImmediate } from 'timers/promises';
import { expect, suite, test, vi } from 'vitest';
import { Switch } from '../sensors/switch/switch';
import { SwitchInfo } from '../sensors/switch/switch-info';
import { HaDiscoverableManager } from './ha-discoverables-manager';

class FakeMqttClient extends EventEmitter {
  connected = false;
  publishAsync = vi.fn(async () => undefined);
  subscribeAsync = vi.fn(async () => []);

  emitConnect() {
    this.connected = true;
    this.emit('connect');
  }
}

suite(HaDiscoverableManager.name, () => {
  test('reruns discoverable initialization after reconnect', async () => {
    const client = new FakeMqttClient();
    const manager = new HaDiscoverableManager(client as never);
    const entity = SwitchInfo.create({
      name: 'Test Switch',
    });

    new Switch(entity, manager);

    client.emitConnect();
    await setImmediate();

    // 1 for the switch command topic + 1 for homeassistant/status
    expect(client.publishAsync).toHaveBeenCalledTimes(1);
    expect(client.subscribeAsync).toHaveBeenCalledTimes(2);

    client.connected = false;
    client.emitConnect();
    await setImmediate();

    expect(client.publishAsync).toHaveBeenCalledTimes(2);
    expect(client.subscribeAsync).toHaveBeenCalledTimes(4);
  });

  test('calls callbacks added while connected immediately and on later reconnects', async () => {
    const client = new FakeMqttClient();
    client.connected = true;
    const manager = new HaDiscoverableManager(client as never);
    const callback = vi.fn();

    manager.addConnectCallback(callback);
    await setImmediate();

    expect(callback).toHaveBeenCalledTimes(1);

    client.connected = false;
    client.emitConnect();
    await setImmediate();

    expect(callback).toHaveBeenCalledTimes(2);
  });
});

test('removal stops discovery and command routing while other entities stay active', async () => {
  const { client, manager } = mqttTestContext();
  const fan = new Fan(FanInfo.create({ name: 'Fan', directionCommandTopic: 'fan/set' }), manager);
  const light = new Switch(SwitchInfo.create({ name: 'Light' }), manager);
  const removed = vi.fn();
  const active = vi.fn();
  fan.on('command.string', removed);
  light.on('command.string', active);
  client.emit('connect');
  await setImmediate();
  client.publishAsync.mockClear();
  client.emit('message', 'fan/set', Buffer.from('reverse'));
  await fan.unregister();
  expect(manager.getEntities()).toEqual([light]);
  expect(client.publishAsync.mock.calls).toEqual([
    ['homeassistant/fan/Fan/config', '', { retain: true }],
    ['hmd/fan/Fan/state', '', { retain: true }],
    ['hmd/fan/Fan/attributes', '', { retain: true }],
  ]);
  client.publishAsync.mockClear();
  client.subscribeAsync.mockClear();
  client.emit('message', 'homeassistant/status', Buffer.from('online'));
  client.emit('connect');
  await setImmediate();
  client.emit('message', fan.commandTopic, Buffer.from('ON'));
  client.emit('message', 'fan/set', Buffer.from('forward'));
  client.emit('message', light.commandTopic, Buffer.from('ON'));
  await setImmediate();
  expect(removed).not.toHaveBeenCalled();
  expect(active).toHaveBeenCalledExactlyOnceWith(
    'ON',
    light,
    light.commandTopic,
    expect.any(Object),
  );
  expect(client.publishAsync.mock.calls.map(([topic]) => topic)).toEqual([
    'homeassistant/switch/Light/config',
    'homeassistant/switch/Light/config',
  ]);
  expect(client.subscribeAsync.mock.calls.map(([topic]) => topic).sort()).toEqual(
    ['homeassistant/status', light.commandTopic].sort(),
  );
});

test('register restores commands and reconnects once despite queued initialization', async () => {
  const { client, manager } = mqttTestContext();
  client.connected = true;
  const light = new Switch(SwitchInfo.create({ name: 'Light' }), manager);
  const handler = vi.fn();
  light.on('command.string', handler);
  await light.unregister();
  client.publishAsync.mockClear();
  await light.register();
  client.emit('message', light.commandTopic, Buffer.from('ON'));
  await setImmediate();
  expect(handler).toHaveBeenCalledTimes(1);
  expect(client.publishAsync).toHaveBeenCalledTimes(1);
  await light.register();
  expect(manager.getEntities()).toEqual([light]);
  expect(client.subscribeAsync).toHaveBeenCalledExactlyOnceWith(light.commandTopic, { qos: 1 });
  client.publishAsync.mockClear();
  client.subscribeAsync.mockClear();
  client.emit('connect');
  await setImmediate();
  expect(client.publishAsync).toHaveBeenCalledTimes(1);
  expect(client.subscribeAsync.mock.calls.map(([topic]) => topic).sort()).toEqual(
    ['homeassistant/status', light.commandTopic].sort(),
  );
});

test('unregisterAll aggregates failures and retries only failed entities', async () => {
  const { client, manager } = mqttTestContext();
  const failed = new Switch(SwitchInfo.create({ name: 'Failed' }), manager);
  new Switch(SwitchInfo.create({ name: 'Removed' }), manager);
  const error = new Error('publish failed');
  client.publishAsync.mockResolvedValueOnce(undefined).mockRejectedValueOnce(error);
  await expect(manager.unregisterAll()).rejects.toMatchObject({ errors: [error] });
  expect(manager.getEntities()).toEqual([failed]);
  client.publishAsync.mockClear();
  await manager.unregisterAll();
  expect(manager.getEntities()).toEqual([]);
  expect(client.publishAsync.mock.calls.map(([topic]) => topic)).toEqual([
    'homeassistant/switch/Failed/config',
    'hmd/switch/Failed/state',
    'hmd/switch/Failed/attributes',
  ]);
});

test('a pending subscription cannot reclaim a shared command topic after removal', async () => {
  const { client, manager } = mqttTestContext();
  const fan = (name: string) =>
    new Fan(FanInfo.create({ name, directionCommandTopic: 'shared/set' }), manager);
  const oldFan = fan('Old');
  const currentFan = fan('Current');
  await oldFan.subscribe();
  await currentFan.subscribe();
  const handler = vi.fn();
  currentFan.on('command.string', handler);
  let finish!: () => void;
  client.subscribeAsync.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve([]);
      }),
  );
  const pending = oldFan.subscribe();
  await oldFan.unregister();
  finish();
  await pending;
  client.emit('message', 'shared/set', Buffer.from('forward'));
  await setImmediate();
  expect(handler).toHaveBeenCalledExactlyOnceWith(
    'forward',
    currentFan,
    'shared/set',
    expect.any(Object),
  );
});
