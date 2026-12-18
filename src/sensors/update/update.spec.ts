import { expect, suite, test, vi } from 'vitest';
import { setImmediate } from 'timers/promises';
import { Update, UpdateInfo } from '../index';
import { mqttTestContext } from '../../testing/mqtt-client';
import { publishedDiscovery, subscribedTopics } from '../../testing/discovery';

suite('Update', () => {
  test('a version-only reporter publishes versions without an install control', async () => {
    const context = mqttTestContext();
    const update = new Update(
      UpdateInfo.create({ name: 'Firmware', latestVersionTopic: 'firmware/latest' }),
      context.manager,
    );
    await update.updateState({
      installed_version: '1.0',
      latest_version: '2.0',
      in_progress: true,
      update_percentage: 25,
    });
    await update.setLatestVersion('2.1');
    await update.subscribe();

    expect(context.client.publishAsync).toHaveBeenCalledWith(
      'hmd/update/Firmware/state',
      '{"installed_version":"1.0","latest_version":"2.0","in_progress":true,"update_percentage":25}',
      { retain: true },
    );
    expect(context.client.publishAsync).toHaveBeenLastCalledWith('firmware/latest', '2.1', {
      retain: true,
    });
    const config = publishedDiscovery(context, 'update');
    expect(config).not.toHaveProperty('command_topic');
    expect(config).not.toHaveProperty('payload_install');
    expect(subscribedTopics(context)).toEqual([]);
  });

  test.each([
    { topic: 'generated', commandTopic: undefined, expected: 'hmd/update/Firmware/state/command' },
    { topic: 'explicit', commandTopic: 'firmware/install', expected: 'firmware/install' },
  ])(
    'an installer with a $topic topic advertises it and receives the install payload',
    async ({ commandTopic, expected }) => {
      const context = mqttTestContext();
      const update = new Update(
        UpdateInfo.create({ name: 'Firmware', payloadInstall: 'upgrade', commandTopic }),
        context.manager,
      );
      await update.updateState({ installed_version: '1.0' });
      await update.subscribe();

      const config = publishedDiscovery(context, 'update');
      expect(config).toMatchObject({ command_topic: expected, payload_install: 'upgrade' });
      expect(subscribedTopics(context)).toEqual([expected]);

      const handler = vi.fn();
      update.on('command.string', handler);
      context.client.emit('message', config.command_topic, Buffer.from('upgrade'), {});
      await setImmediate();
      expect(handler).toHaveBeenCalledExactlyOnceWith(
        'upgrade',
        update,
        expected,
        expect.anything(),
      );
    },
  );

  test('rejects a command topic without an install payload at creation', () => {
    expect(() => UpdateInfo.create({ name: 'Firmware', commandTopic: 'firmware/install' })).toThrow(
      Error,
    );
  });
});
