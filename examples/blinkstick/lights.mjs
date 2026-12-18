import { DeviceInfo, HaDiscoverableManager, Light, LightInfo } from '../../dist/index.mjs';

/**
 * Exposes every LED of a BlinkStick as a Home Assistant JSON light.
 * Each Home Assistant command is applied to its LED, then the LED's observed color is published.
 */
export function exposeBlinkstick(blinkstick, client) {
  const manager = HaDiscoverableManager.withSettings({ client });
  const device = DeviceInfo.create({
    name: 'TEST-Blinkstick',
    identifiers: [`TEST-${blinkstick.serial}`],
    manufacturer: 'BlinkStick',
  });
  const ledCount = blinkstick.describeDevice()?.ledCount ?? 1;

  return Array.from({ length: ledCount }, (_, index) => {
    const light = new Light(
      LightInfo.create({
        name: `TEST-Blinkstick-${index}`,
        uniqueId: `TEST-${blinkstick.serial}-${index}`,
        device,
        supportedColorModes: ['rgb'],
      }),
      manager,
    );

    light.withCommand(async ({ state, color }) => {
      if (state === 'OFF') {
        await blinkstick.setColor('black', { index });
      } else if (color) {
        await blinkstick.setColor(color.r, color.g, color.b, { index });
      } else {
        await blinkstick.setColor('white', { index });
      }
      const [r, g, b] = await blinkstick.getColor(index);
      await light.updateState({
        state: r || g || b ? 'ON' : 'OFF',
        color_mode: 'rgb',
        color: { r, g, b },
        brightness: Math.max(r, g, b),
      });
    });

    return light;
  });
}
