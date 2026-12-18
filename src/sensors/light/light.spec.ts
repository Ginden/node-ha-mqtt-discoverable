import { expect, suite, test } from 'vitest';
import { mqttTestContext } from '../../testing/mqtt-client';
import { ColorMode } from '../../types';
import { Light } from './light';
import { LightInfo } from './light-info';

function publishedTo(
  client: ReturnType<typeof mqttTestContext>['client'],
  topic: string,
): unknown[] {
  return client.publishAsync.mock.calls
    .filter(([calledTopic]) => calledTopic === topic)
    .map(([, payload]) => JSON.parse(String(payload)));
}

suite('MQTT JSON light', () => {
  test('registers a name-only light and publishes its on/off JSON state', async () => {
    const { client, manager } = mqttTestContext();
    const light = new Light(LightInfo.create({ name: 'Lamp' }), manager);

    await light.register();
    await light.switchOn();
    await light.switchOff();

    const [config] = publishedTo(client, 'homeassistant/light/Lamp/config');
    expect(config).toMatchObject({ name: 'Lamp', schema: 'json' });
    expect(config).not.toHaveProperty('optimistic');
    expect(publishedTo(client, 'hmd/light/Lamp/state')).toEqual([
      { state: 'ON' },
      { state: 'OFF' },
    ]);
  });

  test.each([true, false])('advertises an explicit optimistic=%s', async (optimistic) => {
    const { client, manager } = mqttTestContext();
    const light = new Light(LightInfo.create({ name: 'Lamp', optimistic }), manager);

    await light.register();

    expect(publishedTo(client, 'homeassistant/light/Lamp/config')).toEqual([
      expect.objectContaining({ optimistic }),
    ]);
  });

  test('publishes an RGB sample for a light advertising only supported color modes', async () => {
    const { client, manager } = mqttTestContext();
    const light = new Light(
      LightInfo.create({ name: 'Lamp', supportedColorModes: [ColorMode.rgb] }),
      manager,
    );

    await light.color(ColorMode.rgb, { r: 255, g: 64, b: 0 });

    expect(publishedTo(client, 'hmd/light/Lamp/state')).toEqual([
      { state: 'ON', color_mode: 'rgb', color: { r: 255, g: 64, b: 0 } },
    ]);
  });

  test('keeps accepting advertised colors from callers that set the legacy colorMode flag', async () => {
    const { client, manager } = mqttTestContext();
    const light = new Light(
      LightInfo.create({ name: 'Lamp', colorMode: true, supportedColorModes: [ColorMode.hs] }),
      manager,
    );

    await light.color(ColorMode.hs, { h: 120, s: 50 });

    expect(publishedTo(client, 'hmd/light/Lamp/state')).toEqual([
      { state: 'ON', color_mode: 'hs', color: { h: 120, s: 50 } },
    ]);
  });

  test.each([
    ['without the legacy flag', {}],
    ['with the legacy flag', { colorMode: true }],
  ])('rejects an unadvertised color mode %s before publishing', (_, legacy) => {
    const { client, manager } = mqttTestContext();
    const light = new Light(
      LightInfo.create({ name: 'Lamp', supportedColorModes: [ColorMode.rgb], ...legacy }),
      manager,
    );

    expect(() => light.color(ColorMode.hs, { h: 120, s: 50 })).toThrow(RangeError);
    expect(client.publishAsync).not.toHaveBeenCalled();
  });
});
