import { EventEmitter } from 'events';
import { setImmediate } from 'timers/promises';
import { expect, suite, test, vi } from 'vitest';
import { HaDiscoverableManager } from '../../settings';
import { Cover } from './cover';
import { CoverInfo } from './cover-info';

class FakeMqttClient extends EventEmitter {
  connected = false;
  publishAsync = vi.fn(async () => undefined);
  subscribeAsync = vi.fn(async (...args: [string, unknown?]) => {
    void args;
    return [];
  });
}

const retentionCombinations = [
  { retain: undefined, retainState: undefined, discovered: undefined, published: true },
  { retain: false, retainState: true, discovered: false, published: true },
  { retain: true, retainState: false, discovered: true, published: false },
];

suite('MQTT cover', () => {
  test.each(retentionCombinations)(
    'command retention $retain and feedback retention $retainState are independent',
    async ({ retain, retainState, discovered, published }) => {
      const client = new FakeMqttClient();
      const cover = new Cover(
        CoverInfo.create({ name: 'Blind', retain, positionTopic: 'blind/height' }),
        new HaDiscoverableManager(client as never),
      );
      if (retainState !== undefined) cover.retainState = retainState;

      await cover.open();
      await cover.setPosition(40);

      expect(cover.generateConfig().retain).toBe(discovered);
      expect(client.publishAsync).toHaveBeenCalledWith('hmd/cover/Blind/state', 'open', {
        retain: published,
      });
      expect(client.publishAsync).toHaveBeenCalledWith('blind/height', '40', {
        retain: published,
      });
    },
  );

  test('keeps the original channels without enabling tilt or position by default', async () => {
    const client = new FakeMqttClient();
    const cover = new Cover(
      CoverInfo.create({ name: 'Blind' }),
      new HaDiscoverableManager(client as never),
    );
    const config = cover.generateConfig();
    expect(config).toMatchObject({
      state_topic: 'hmd/cover/Blind/state',
      command_topic: 'hmd/cover/Blind/state/command',
      payload_open: 'OPEN',
      position_closed: 0,
      position_open: 100,
    });
    expect(
      Object.keys(config).filter((key) => key.includes('tilt') || key.endsWith('position_topic')),
    ).toEqual([]);
    expect(() => cover.setTiltPosition(0)).toThrow(/tilt_status_topic/);
    await cover.open();
    expect(client.publishAsync).toHaveBeenCalledWith('hmd/cover/Blind/state', 'open', {
      retain: true,
    });
  });

  test('advertises cover templates and tilt geometry using MQTT discovery keys', () => {
    const cover = new Cover(
      CoverInfo.create({
        name: 'Blind',
        stateTopic: 'blind/state',
        valueTemplate: '{{ value_json.state }}',
        positionTopic: 'blind/height',
        positionTemplate: '{{ value_json.height }}',
        setPositionTopic: 'blind/lift',
        setPositionTemplate: 'lift {{ position }}',
        tiltCommandTopic: 'blind/rotate',
        tiltCommandTemplate: 'rotate {{ tilt_position }}',
        tiltStatusTopic: 'blind/angle',
        tiltStatusTemplate: '{{ value_json.angle }}',
        tiltStartAngle: -90,
        tiltEndAngle: 90,
        openTiltPosition: 50,
        closedTiltPositions: [0, 100],
        tiltOptimistic: false,
        payloadStopTilt: 'HALT',
      }),
      new HaDiscoverableManager(new FakeMqttClient() as never),
    );
    expect(cover.generateConfig()).toMatchObject({
      state_topic: 'blind/state',
      value_template: '{{ value_json.state }}',
      position_topic: 'blind/height',
      position_template: '{{ value_json.height }}',
      set_position_topic: 'blind/lift',
      set_position_template: 'lift {{ position }}',
      tilt_command_topic: 'blind/rotate',
      tilt_command_template: 'rotate {{ tilt_position }}',
      tilt_status_topic: 'blind/angle',
      tilt_status_template: '{{ value_json.angle }}',
      tilt_start_angle: -90,
      tilt_end_angle: 90,
      open_tilt_position: 50,
      closed_tilt_positions: [0, 100],
      tilt_optimistic: false,
      payload_stop_tilt: 'HALT',
    });
  });

  test('publishes native tilt and reversed lift positions on distinct feedback channels', async () => {
    const client = new FakeMqttClient();
    const cover = new Cover(
      CoverInfo.create({
        name: 'Blind',
        tiltStatusTopic: 'blind/tilt',
        tiltMin: -90,
        tiltMax: 90,
        positionTopic: 'blind/height',
        positionOpen: 0,
        positionClosed: 100,
      }),
      new HaDiscoverableManager(client as never),
    );
    cover.retainState = false;
    await cover.setTiltPosition(-90);
    await cover.setPosition(0);
    expect(client.publishAsync).toHaveBeenCalledWith('blind/tilt', '-90', { retain: false });
    expect(client.publishAsync).toHaveBeenCalledWith('blind/height', '0', { retain: false });
    expect(() => cover.setTiltPosition(91)).toThrow(RangeError);
    expect(() => cover.setTiltPosition(NaN)).toThrow(RangeError);
    expect(() => cover.setPosition(-1)).toThrow(RangeError);
  });

  test('routes JSON commands once per shared topic and resubscribes on reconnect', async () => {
    const client = new FakeMqttClient();
    const cover = new Cover(
      CoverInfo.create({
        name: 'Blind',
        tiltCommandTopic: 'blind/control',
        positionTopic: 'blind/height',
        setPositionTopic: 'blind/control',
      }),
      new HaDiscoverableManager(client as never),
    );
    const handler = vi.fn();
    cover.on('command.json', handler);
    await cover.subscribe();
    client.emit('message', 'blind/control', Buffer.from('42'), {});
    await setImmediate();
    expect(handler).toHaveBeenCalledExactlyOnceWith(42, cover, 'blind/control', expect.any(Object));
    client.emit('connect');
    await setImmediate();
    expect(
      client.subscribeAsync.mock.calls.filter(([topic]) => topic === 'blind/control'),
    ).toHaveLength(2);
  });

  test.each([
    { positionTemplate: '{{ value }}' },
    { setPositionTopic: 'blind/lift' },
    { setPositionTemplate: '{{ position }}' },
    { tiltCommandTemplate: '{{ tilt_position }}' },
    { tiltStatusTemplate: '{{ value }}' },
    { tiltMin: 100 },
    { tiltStartAngle: 0 },
    { tiltStartAngle: 45, tiltEndAngle: 45 },
    { closedTiltPositions: [100] as 100[] },
    { tiltStartAngle: -90, tiltEndAngle: 90, openTiltPosition: 0 },
    { tiltStartAngle: 0, tiltEndAngle: 90, closedTiltPositions: [0] as 0[] },
  ])('rejects invalid cover configuration %o', (options) => {
    expect(() => CoverInfo.create({ name: 'Blind', ...options })).toThrow();
  });
});
