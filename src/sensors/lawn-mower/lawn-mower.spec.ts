import { expect, suite, test } from 'vitest';
import { setImmediate } from 'timers/promises';
import { LawnMower, LawnMowerInfo } from '../index';
import { mqttTestContext } from '../../testing/mqtt-client';
import { publishedDiscovery, subscribedTopics } from '../../testing/discovery';

const COMMAND_KEYS = [
  'start_mowing_command_topic',
  'pause_command_topic',
  'dock_command_topic',
  'stop_command_topic',
];

function advertisedCommandTopics(config: Record<string, unknown>) {
  return Object.fromEntries(COMMAND_KEYS.filter((key) => key in config).map((k) => [k, config[k]]));
}

const discovery = (context: ReturnType<typeof mqttTestContext>) =>
  publishedDiscovery(context, 'lawn_mower');

suite('LawnMower', () => {
  test('a dock-only mower advertises and subscribes to just the dock command', async () => {
    const context = mqttTestContext();
    const mower = new LawnMower(
      LawnMowerInfo.create({ name: 'Garden', controls: ['dock'] }),
      context.manager,
    );
    await mower.setActivity('docked');
    await mower.subscribe();

    expect(advertisedCommandTopics(discovery(context))).toEqual({
      dock_command_topic: 'hmd/lawn_mower/Garden/state/dock/command',
    });
    expect(subscribedTopics(context)).toEqual(['hmd/lawn_mower/Garden/state/dock/command']);
  });

  test('an explicit dock topic alone enables only the dock control', async () => {
    const context = mqttTestContext();
    const mower = new LawnMower(
      LawnMowerInfo.create({ name: 'Garden', dockCommandTopic: 'garden/dock' }),
      context.manager,
    );
    await mower.setActivity('docked');
    await mower.subscribe();

    expect(advertisedCommandTopics(discovery(context))).toEqual({
      dock_command_topic: 'garden/dock',
    });
    expect(subscribedTopics(context)).toEqual(['garden/dock']);
  });

  test('an activity-only mower publishes telemetry without command topics', async () => {
    const context = mqttTestContext();
    const mower = new LawnMower(
      LawnMowerInfo.create({ name: 'Garden', activityStateTopic: 'garden/activity' }),
      context.manager,
    );
    await mower.setActivity('mowing');
    await mower.subscribe();

    expect(context.client.publishAsync).toHaveBeenLastCalledWith('garden/activity', 'mowing', {
      retain: true,
    });
    expect(advertisedCommandTopics(discovery(context))).toEqual({});
    expect(subscribedTopics(context)).toEqual([]);
  });

  test('a fully controllable mower keeps the generated topics across reconnects', async () => {
    const context = mqttTestContext();
    const generated = {
      start_mowing_command_topic: 'hmd/lawn_mower/Garden/state/start/command',
      pause_command_topic: 'hmd/lawn_mower/Garden/state/pause/command',
      dock_command_topic: 'hmd/lawn_mower/Garden/state/dock/command',
      stop_command_topic: 'garden/stop',
    };
    const mower = new LawnMower(
      LawnMowerInfo.create({
        name: 'Garden',
        controls: ['start_mowing', 'pause', 'dock'],
        stopCommandTopic: 'garden/stop',
        startMowingCommandTemplate: 'start',
      }),
      context.manager,
    );
    await mower.setActivity('mowing');
    const config = discovery(context);
    expect(advertisedCommandTopics(config)).toEqual(generated);
    expect(config).toMatchObject({ start_mowing_command_template: 'start' });
    expect(config).not.toHaveProperty('command_topic');

    for (let i = 0; i < 2; i++) {
      context.client.emit('connect');
      await setImmediate();
    }
    expect(subscribedTopics(context).sort()).toEqual(
      [...Object.values(generated), ...Object.values(generated)].sort(),
    );
  });

  test('reports the idle activity on the activity topic', async () => {
    const context = mqttTestContext();
    const mower = new LawnMower(LawnMowerInfo.create({ name: 'Garden' }), context.manager);
    await mower.setActivity('idle');

    expect(discovery(context)).toMatchObject({
      activity_state_topic: 'hmd/lawn_mower/Garden/state',
    });
    expect(context.client.publishAsync).toHaveBeenLastCalledWith(
      'hmd/lawn_mower/Garden/state',
      'idle',
      { retain: true },
    );
  });

  test('rejects an unknown control before publishing', () => {
    expect(() => LawnMowerInfo.create({ name: 'Garden', controls: ['mow' as never] })).toThrow();
  });
});
