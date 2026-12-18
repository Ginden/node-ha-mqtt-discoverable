import { expect, suite, test, vi } from 'vitest';
import { mqttTestContext } from '../../src/testing/mqtt-client';
import { exposeBlinkstick } from './lights.mjs';

// Run the example against the library sources, so the test does not depend on a prior build.
vi.mock('../../dist/index.mjs', () => import('../../src'));

/** Stand-in for a two-LED BlinkStick that remembers the color of each LED. */
function fakeBlinkstick() {
  const leds = [
    [0, 0, 0],
    [0, 0, 0],
  ];
  return {
    leds,
    serial: 'BS000001-3.0',
    describeDevice: () => ({ ledCount: leds.length }),
    async setColor(...args) {
      const { index } = args.pop();
      leds[index] = args.length === 3 ? args : args[0] === 'black' ? [0, 0, 0] : [255, 255, 255];
    },
    async getColor(index) {
      return [...leds[index]];
    },
  };
}

function discoveryConfigs(client) {
  return client.publishAsync.mock.calls
    .filter(([topic]) => topic.endsWith('/config'))
    .map(([, payload]) => JSON.parse(payload));
}

suite('BlinkStick example', () => {
  test('advertises one RGB JSON light per LED on the shared device', async () => {
    const { client } = mqttTestContext();
    exposeBlinkstick(fakeBlinkstick(), client);

    client.connected = true;
    client.emit('connect');

    await vi.waitFor(() => expect(discoveryConfigs(client)).toHaveLength(2));
    expect(discoveryConfigs(client)).toEqual(
      [0, 1].map((index) =>
        expect.objectContaining({
          name: `TEST-Blinkstick-${index}`,
          unique_id: `TEST-BS000001-3.0-${index}`,
          schema: 'json',
          supported_color_modes: ['rgb'],
          device: expect.objectContaining({ identifiers: ['TEST-BS000001-3.0'] }),
        }),
      ),
    );
  });

  test('applies a light command to its LED and publishes the observed state', async () => {
    const { client } = mqttTestContext();
    const blinkstick = fakeBlinkstick();
    const [, second] = exposeBlinkstick(blinkstick, client);
    client.connected = true;
    client.emit('connect');
    await vi.waitFor(() =>
      expect(client.subscribeAsync).toHaveBeenCalledWith(second.commandTopic, expect.anything()),
    );
    const [{ state_topic: stateTopic }] = discoveryConfigs(client).filter(
      (config) => config.command_topic === second.commandTopic,
    );

    client.emit(
      'message',
      second.commandTopic,
      Buffer.from('{"state":"ON","color":{"r":10,"g":20,"b":30},"brightness":30}'),
      {},
    );

    await vi.waitFor(() =>
      expect(client.publishAsync).toHaveBeenCalledWith(stateTopic, expect.anything(), {
        retain: true,
      }),
    );
    expect(blinkstick.leds).toEqual([
      [0, 0, 0],
      [10, 20, 30],
    ]);
    const published = client.publishAsync.mock.calls.filter(([topic]) => topic === stateTopic);
    expect(published.map(([, payload]) => JSON.parse(payload))).toEqual([
      { state: 'ON', color_mode: 'rgb', color: { r: 10, g: 20, b: 30 }, brightness: 30 },
    ]);
  });
});
