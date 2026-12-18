import { expect, suite, test } from 'vitest';
import { setImmediate } from 'timers/promises';
import { Camera, CameraInfo } from '../index';
import { mqttTestContext } from '../../testing/mqtt-client';
import { publishedDiscovery, subscribedTopics } from '../../testing/discovery';

/** A 1x1 PNG. */
const FRAME = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

suite('Camera', () => {
  test.each([
    { case: 'default', topic: undefined, expected: 'hmd/camera/Porch/state' },
    { case: 'explicit', topic: 'porch/frame', expected: 'porch/frame' },
  ])('publishes frame bytes to the advertised $case topic', async ({ topic, expected }) => {
    const context = mqttTestContext();
    const camera = new Camera(CameraInfo.create({ name: 'Porch', topic }), context.manager);
    await camera.publishFrame(FRAME);

    const config = publishedDiscovery(context, 'camera');
    expect(config.topic).toBe(expected);
    expect(config).not.toHaveProperty('state_topic');
    expect(config).not.toHaveProperty('command_topic');
    const frames = context.client.publishAsync.mock.calls.filter(([t]) => t === config.topic);
    expect(frames).toEqual([[expected, FRAME, { retain: true }]]);
  });

  test('creates no command subscription on registration or reconnect', async () => {
    const context = mqttTestContext();
    const camera = new Camera(CameraInfo.create({ name: 'Porch' }), context.manager);
    await camera.register();
    context.client.emit('connect');
    await setImmediate();

    expect(publishedDiscovery(context, 'camera')).toHaveProperty('topic');
    expect(subscribedTopics(context)).toEqual([]);
  });
});
