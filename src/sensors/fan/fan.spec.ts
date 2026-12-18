import { EventEmitter } from 'events';
import { setImmediate } from 'timers/promises';
import { expect, suite, test, vi } from 'vitest';
import { HaDiscoverableManager } from '../../settings';
import { Fan } from './fan';
import { FanInfo } from './fan-info';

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

suite('MQTT fan', () => {
  test.each(retentionCombinations)(
    'command retention $retain and feedback retention $retainState are independent',
    async ({ retain, retainState, discovered, published }) => {
      const client = new FakeMqttClient();
      const fan = new Fan(
        FanInfo.create({ name: 'Fan', retain, percentageStateTopic: 'fan/speed' }),
        new HaDiscoverableManager(client as never),
      );
      if (retainState !== undefined) fan.retainState = retainState;

      await fan.switchOn();
      await fan.setPercentage(50);

      expect(fan.generateConfig().retain).toBe(discovered);
      expect(client.publishAsync).toHaveBeenCalledWith('hmd/fan/Fan/state', 'ON', {
        retain: published,
      });
      expect(client.publishAsync).toHaveBeenCalledWith('fan/speed', '50', { retain: published });
    },
  );

  test('writes fan discovery configuration', async () => {
    const client = new FakeMqttClient();
    const manager = new HaDiscoverableManager(client as never);
    const fan = new Fan(
      FanInfo.create({
        name: 'Bedroom Fan',
        directionCommandTopic: 'bedroom/fan/direction/command',
        directionStateTopic: 'bedroom/fan/direction/state',
        percentageCommandTopic: 'bedroom/fan/percentage/command',
        percentageStateTopic: 'bedroom/fan/percentage/state',
        presetModeCommandTopic: 'bedroom/fan/preset/command',
        presetModes: ['eco', 'boost'],
      }),
      manager,
    );

    await fan.register();

    expect(client.publishAsync).toHaveBeenCalledWith(
      'homeassistant/fan/Bedroom-Fan/config',
      JSON.stringify({
        name: 'Bedroom Fan',
        component: 'fan',
        direction_command_topic: 'bedroom/fan/direction/command',
        direction_state_topic: 'bedroom/fan/direction/state',
        payload_off: 'OFF',
        payload_on: 'ON',
        payload_oscillation_off: 'oscillate_off',
        payload_oscillation_on: 'oscillate_on',
        percentage_command_topic: 'bedroom/fan/percentage/command',
        percentage_state_topic: 'bedroom/fan/percentage/state',
        preset_mode_command_topic: 'bedroom/fan/preset/command',
        preset_modes: ['eco', 'boost'],
        speed_range_max: 100,
        speed_range_min: 1,
        state_topic: 'hmd/fan/Bedroom-Fan/state',
        json_attributes_topic: 'hmd/fan/Bedroom-Fan/attributes',
        command_topic: 'hmd/fan/Bedroom-Fan/state/command',
      }),
      { retain: true, properties: { messageExpiryInterval: 2419200 } },
    );
  });

  test('publishes supported fan state updates', async () => {
    const client = new FakeMqttClient();
    const manager = new HaDiscoverableManager(client as never);
    const fan = new Fan(
      FanInfo.create({
        name: 'Bedroom Fan',
        directionStateTopic: 'bedroom/fan/direction/state',
        oscillationStateTopic: 'bedroom/fan/oscillation/state',
        percentageStateTopic: 'bedroom/fan/percentage/state',
        presetModeCommandTopic: 'bedroom/fan/preset/command',
        presetModeStateTopic: 'bedroom/fan/preset/state',
        presetModes: ['eco'],
      }),
      manager,
    );
    fan.retainState = false;

    await fan.switchOn();
    await fan.setDirection('reverse');
    await fan.setOscillation(true);
    await fan.setPercentage(50);
    await fan.setPresetMode('eco');

    expect(client.publishAsync).toHaveBeenLastCalledWith('bedroom/fan/preset/state', 'eco', {
      retain: false,
    });
    expect(client.publishAsync).toHaveBeenCalledWith('hmd/fan/Bedroom-Fan/state', 'ON', {
      retain: false,
    });
    expect(client.publishAsync).toHaveBeenCalledWith('bedroom/fan/direction/state', 'reverse', {
      retain: false,
    });
    expect(client.publishAsync).toHaveBeenCalledWith(
      'bedroom/fan/oscillation/state',
      'oscillate_on',
      { retain: false },
    );
    expect(client.publishAsync).toHaveBeenCalledWith('bedroom/fan/percentage/state', '50', {
      retain: false,
    });
  });

  test('subscribes to every configured command topic and validates values', async () => {
    const client = new FakeMqttClient();
    const manager = new HaDiscoverableManager(client as never);
    const fan = new Fan(
      FanInfo.create({
        name: 'Bedroom Fan',
        directionCommandTopic: 'bedroom/fan/direction/command',
        oscillationCommandTopic: 'bedroom/fan/oscillation/command',
        percentageCommandTopic: 'bedroom/fan/percentage/command',
        presetModeCommandTopic: 'bedroom/fan/preset/command',
        percentageStateTopic: 'bedroom/fan/percentage/state',
        presetModes: ['eco'],
      }),
      manager,
    );

    await fan.subscribe();

    expect(client.subscribeAsync).toHaveBeenCalledTimes(5);
    expect(() => fan.setPercentage(-1)).toThrow(
      'Fan percentage is not within configured speed range',
    );
    expect(() => fan.setPresetMode('boost')).toThrow('Preset mode boost is not configured');
    expect(() => fan.setDirection('forward')).toThrow('direction state topic is not configured');
  });

  test('handles commands as strings by default without emitting raw payloads', async () => {
    const client = new FakeMqttClient();
    const manager = new HaDiscoverableManager(client as never);
    const fan = new Fan(FanInfo.create({ name: 'Bedroom Fan' }), manager);
    const onStringCommand = vi.fn();
    const onRawCommand = vi.fn();

    fan.on('command.string', onStringCommand);
    fan.on('command.raw', onRawCommand);
    await fan.subscribe();

    client.emit('message', fan.commandTopic, Buffer.from('ON'), {});
    await setImmediate();

    expect(fan.parseJson).toBe(false);
    expect(onStringCommand).toHaveBeenCalledWith(
      'ON',
      fan,
      fan.commandTopic,
      expect.objectContaining({ raw: Buffer.from('ON') }),
    );
    expect(onRawCommand).not.toHaveBeenCalled();
  });

  test('allows consumers to opt back into JSON command parsing', async () => {
    const client = new FakeMqttClient();
    const manager = new HaDiscoverableManager(client as never);
    const fan = new Fan(FanInfo.create({ name: 'Bedroom Fan' }), manager);
    const onJsonCommand = vi.fn();

    fan.parseJson = true;
    fan.on('command.json', onJsonCommand);
    await fan.subscribe();

    client.emit('message', fan.commandTopic, Buffer.from('50'), {});
    await setImmediate();

    expect(onJsonCommand).toHaveBeenCalledWith(
      50,
      fan,
      fan.commandTopic,
      expect.objectContaining({ raw: Buffer.from('50') }),
    );
  });
  test('publishes the off speed and honors a custom state topic', async () => {
    const client = new FakeMqttClient();
    const fan = new Fan(
      FanInfo.create({
        name: 'Custom',
        stateTopic: 'fan/power',
        percentageStateTopic: 'fan/speed',
        speedRangeMin: 10,
        speedRangeMax: 20,
      }),
      new HaDiscoverableManager(client as never),
    );
    await fan.switchOff();
    await fan.setPercentage(9);
    expect(fan.generateConfig()).toMatchObject({ state_topic: 'fan/power' });
    expect(client.publishAsync).toHaveBeenCalledWith('fan/power', 'OFF', { retain: true });
    expect(client.publishAsync).toHaveBeenCalledWith('fan/speed', '9', { retain: true });
    expect(() => fan.setPercentage(NaN)).toThrow(RangeError);
    expect(() =>
      FanInfo.create({ name: 'Empty range', speedRangeMin: 10, speedRangeMax: 10 }),
    ).toThrow(RangeError);
    expect(() => FanInfo.create({ name: 'Invalid', speedRangeMin: 20, speedRangeMax: 10 })).toThrow(
      RangeError,
    );
  });

  test('routes auxiliary commands once and resubscribes after reconnect', async () => {
    const client = new FakeMqttClient();
    const fan = new Fan(
      FanInfo.create({
        name: 'Shared',
        directionCommandTopic: 'fan/control',
        presetModeCommandTopic: 'fan/control',
        presetModes: ['eco'],
      }),
      new HaDiscoverableManager(client as never),
    );
    const handler = vi.fn();
    fan.on('command.string', handler);
    await fan.subscribe();
    expect(client.subscribeAsync).toHaveBeenCalledTimes(2);
    client.emit('message', 'fan/control', Buffer.from('reverse'), {});
    await setImmediate();
    expect(handler).toHaveBeenCalledExactlyOnceWith(
      'reverse',
      fan,
      'fan/control',
      expect.any(Object),
    );
    client.emit('connect');
    await setImmediate();
    expect(
      client.subscribeAsync.mock.calls.filter(([topic]) => topic === 'fan/control'),
    ).toHaveLength(2);
  });
});
