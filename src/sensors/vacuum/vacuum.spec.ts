import { expect, suite, test, vi } from 'vitest';
import { setImmediate } from 'timers/promises';
import { Vacuum, VacuumInfo } from '../index';
import { mqttTestContext } from '../../testing/mqtt-client';
import { publishedDiscovery, subscribedTopics } from '../../testing/discovery';

const COMMAND_TOPIC = 'hmd/vacuum/Cleaner/state/command';

function setUp(info = VacuumInfo.create({ name: 'Cleaner' })) {
  const context = mqttTestContext();
  const vacuum = new Vacuum(info, context.manager);
  return { context, vacuum };
}

suite('Vacuum', () => {
  test('advertises and handles fan speed and custom commands on their topics', async () => {
    const { context, vacuum } = setUp(
      VacuumInfo.create({
        name: 'Cleaner',
        sendCommandTopic: 'cleaner/custom',
        setFanSpeedTopic: 'cleaner/fan',
        fanSpeedList: ['quiet', 'turbo'],
      }),
    );
    await vacuum.updateState({ state: 'cleaning', fan_speed: 'quiet', battery_level: 80 });
    await vacuum.subscribe();

    expect(context.client.publishAsync).toHaveBeenLastCalledWith(
      'hmd/vacuum/Cleaner/state',
      '{"state":"cleaning","fan_speed":"quiet","battery_level":80}',
      { retain: true },
    );
    const config = publishedDiscovery(context, 'vacuum');
    expect(config).toMatchObject({
      schema: 'state',
      fan_speed_list: ['quiet', 'turbo'],
      set_fan_speed_topic: 'cleaner/fan',
      send_command_topic: 'cleaner/custom',
    });
    expect(config.supported_features).toEqual(
      expect.arrayContaining(['fan_speed', 'send_command']),
    );
    expect(subscribedTopics(context).sort()).toEqual(
      ['cleaner/custom', 'cleaner/fan', COMMAND_TOPIC].sort(),
    );

    const handler = vi.fn();
    vacuum.on('command.string', handler);
    context.client.emit('message', 'cleaner/fan', Buffer.from('turbo'), {});
    context.client.emit('message', 'cleaner/custom', Buffer.from('empty_bin'), {});
    await setImmediate();
    expect(handler.mock.calls.map(([payload, , topic]) => [topic, payload])).toEqual([
      ['cleaner/fan', 'turbo'],
      ['cleaner/custom', 'empty_bin'],
    ]);
  });

  test('respects an explicitly restricted feature list', async () => {
    const { context, vacuum } = setUp(
      VacuumInfo.create({
        name: 'Cleaner',
        supportedFeatures: ['start', 'stop'],
        sendCommandTopic: 'cleaner/custom',
        setFanSpeedTopic: 'cleaner/fan',
      }),
    );
    await vacuum.register();
    await vacuum.subscribe();

    expect(publishedDiscovery(context, 'vacuum').supported_features).toEqual(['start', 'stop']);
    expect(subscribedTopics(context)).toEqual([COMMAND_TOPIC]);
  });

  test('an ordinary vacuum keeps the basic controls on its command topic', async () => {
    const { context, vacuum } = setUp();
    await vacuum.register();
    await vacuum.subscribe();

    const config = publishedDiscovery(context, 'vacuum');
    expect(config.command_topic).toBe(COMMAND_TOPIC);
    expect((config.supported_features as string[]).sort()).toEqual(
      ['clean_spot', 'return_home', 'start', 'stop'].sort(),
    );
    expect(subscribedTopics(context)).toEqual([COMMAND_TOPIC]);
  });

  test.each([
    { case: 'fan_speed', supportedFeatures: ['fan_speed'] as const },
    { case: 'send_command', supportedFeatures: ['send_command'] as const },
  ])('rejects the $case feature without its topic', ({ supportedFeatures }) => {
    expect(() =>
      VacuumInfo.create({ name: 'Cleaner', supportedFeatures: [...supportedFeatures] }),
    ).toThrow(Error);
  });

  test('rejects segment cleaning without a unique ID before publication', () => {
    expect(() =>
      VacuumInfo.create({ name: 'Cleaner', cleanSegmentsCommandTopic: 'cleaner/segments' }),
    ).toThrow(Error);
  });

  test('publishes segment names and subscribes to segment cleaning commands', async () => {
    const { context, vacuum } = setUp(
      VacuumInfo.create({
        name: 'Cleaner',
        uniqueId: 'cleaner-1',
        cleanSegmentsCommandTopic: 'cleaner/segments',
      }),
    );
    await vacuum.updateState({ state: 'docked', segments: { '1': 'Kitchen', '2': 'Hall' } });
    await vacuum.subscribe();

    expect(context.client.publishAsync).toHaveBeenLastCalledWith(
      'hmd/vacuum/Cleaner/state',
      '{"state":"docked","segments":{"1":"Kitchen","2":"Hall"}}',
      { retain: true },
    );
    expect(publishedDiscovery(context, 'vacuum')).toMatchObject({
      unique_id: 'cleaner-1',
      clean_segments_command_topic: 'cleaner/segments',
    });
    expect(subscribedTopics(context)).toContain('cleaner/segments');
  });
});
