import { setImmediate } from 'timers/promises';
import { expect, suite, test, vi } from 'vitest';
import { mqttTestContext } from '../testing/mqtt-client';
import { HaDiscoverableManager } from '../settings';
import { Climate, ClimateInfo, Fan, FanInfo, Humidifier, HumidifierInfo } from './index';

type Platform = {
  platform: string;
  listKey: string;
  topicKey: string;
  discoveryKeys: [list: string, topic: string];
  create: (props: Record<string, unknown>) => unknown;
  entity: (
    props: Record<string, unknown>,
    manager: HaDiscoverableManager,
  ) => Fan | Climate | Humidifier;
};

// Home Assistant groups these with vol.Inclusive: both or neither.
const platforms: Platform[] = [
  {
    platform: 'fan',
    listKey: 'presetModes',
    topicKey: 'presetModeCommandTopic',
    discoveryKeys: ['preset_modes', 'preset_mode_command_topic'],
    create: (props) => FanInfo.create({ name: 'Paired', ...props }),
    entity: (props, manager) => new Fan(FanInfo.create({ name: 'Paired', ...props }), manager),
  },
  {
    platform: 'climate',
    listKey: 'presetModes',
    topicKey: 'presetModeCommandTopic',
    discoveryKeys: ['preset_modes', 'preset_mode_command_topic'],
    create: (props) => ClimateInfo.create({ name: 'Paired', ...props }),
    entity: (props, manager) =>
      new Climate(ClimateInfo.create({ name: 'Paired', ...props }), manager),
  },
  {
    platform: 'humidifier',
    listKey: 'modes',
    topicKey: 'modeCommandTopic',
    discoveryKeys: ['modes', 'mode_command_topic'],
    create: (props) => HumidifierInfo.create({ name: 'Paired', ...props }),
    entity: (props, manager) =>
      new Humidifier(HumidifierInfo.create({ name: 'Paired', ...props }), manager),
  },
];

suite.each(platforms)('$platform mode list and command topic', (p) => {
  test('are accepted together', () => {
    expect(() => p.create({ [p.listKey]: ['eco'], [p.topicKey]: 'dev/mode/set' })).not.toThrow();
  });

  test('are accepted when both are omitted', () => {
    expect(() => p.create({})).not.toThrow();
  });

  test('reject the list without the command topic', () => {
    expect(() => p.create({ [p.listKey]: ['eco'] })).toThrow(TypeError);
  });

  test('reject an explicitly empty list without the command topic', () => {
    expect(() => p.create({ [p.listKey]: [] })).toThrow(TypeError);
  });

  test('reject the command topic without the list', () => {
    expect(() => p.create({ [p.topicKey]: 'dev/mode/set' })).toThrow(TypeError);
  });

  test('advertise both keys and deliver a selected mode before and after reconnect', async () => {
    const { client, manager } = mqttTestContext();
    const entity = p.entity({ [p.listKey]: ['eco'], [p.topicKey]: 'dev/mode/set' }, manager);
    const handler = vi.fn();
    entity.on('command.string', handler);

    client.emit('connect');
    await setImmediate();
    client.emit('message', 'dev/mode/set', Buffer.from('eco'), {});
    await setImmediate();

    client.emit('connect');
    await setImmediate();
    client.emit('message', 'dev/mode/set', Buffer.from('eco'), {});
    await setImmediate();

    expect(entity.generateConfig()).toMatchObject({
      [p.discoveryKeys[0]]: ['eco'],
      [p.discoveryKeys[1]]: 'dev/mode/set',
    });
    expect(
      client.subscribeAsync.mock.calls.filter(([topic]) => topic === 'dev/mode/set'),
    ).toHaveLength(2);
    expect(handler).toHaveBeenCalledTimes(2);
    expect(handler).toHaveBeenLastCalledWith('eco', entity, 'dev/mode/set', expect.any(Object));
  });
});
