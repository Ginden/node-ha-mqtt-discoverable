import { expect, test } from 'vitest';
import { Valve, ValveInfo } from '../index';
import { mqttTestContext } from '../../testing/mqtt-client';

test('publishes native positions including reversed ranges and rejects conflicting payloads', async () => {
  const { client, manager } = mqttTestContext();
  const valve = new Valve(
    ValveInfo.create({
      name: 'Water',
      reportsPosition: true,
      positionClosed: 255,
      positionOpen: 0,
    }),
    manager,
  );
  await valve.setPosition(128);
  await valve.updateState('closed');
  expect(client.publishAsync).toHaveBeenCalledWith('hmd/valve/Water/state', '128', {
    retain: true,
  });
  expect(client.publishAsync).toHaveBeenLastCalledWith('hmd/valve/Water/state', '255', {
    retain: true,
  });
  expect(() => valve.setPosition(256)).toThrow(RangeError);
  expect(() =>
    ValveInfo.create({ name: 'Invalid', reportsPosition: true, payloadOpen: 'OPEN' }),
  ).toThrow('Position-reporting valves');
});

async function publishedValveConfig(info: ValveInfo) {
  const { client, manager } = mqttTestContext();
  await new Valve(info, manager).writeConfig();
  return JSON.parse(String(client.publishAsync.mock.calls[0][1]));
}

test('advertises a close-only valve with an explicitly disabled open command', async () => {
  const config = await publishedValveConfig(
    ValveInfo.create({ name: 'Shutoff', payloadOpen: null, payloadClose: 'SHUT' }),
  );

  expect(config).toHaveProperty('payload_open', null);
  expect(config).toHaveProperty('payload_close', 'SHUT');
  expect(config).not.toHaveProperty('payload_stop');
  expect(config).not.toHaveProperty('state_open');
});

test('advertises an open-only valve with an explicitly disabled close command', async () => {
  const config = await publishedValveConfig(
    ValveInfo.create({ name: 'Drain', payloadOpen: 'RELEASE', payloadClose: null }),
  );

  expect(config).toHaveProperty('payload_open', 'RELEASE');
  expect(config).toHaveProperty('payload_close', null);
});

test('omits both direction payloads so Home Assistant applies its defaults', async () => {
  const config = await publishedValveConfig(ValveInfo.create({ name: 'Plain' }));

  expect(config).not.toHaveProperty('payload_open');
  expect(config).not.toHaveProperty('payload_close');
});

test('rejects a disabled direction on a position-reporting valve', () => {
  expect(() =>
    ValveInfo.create({ name: 'Invalid', reportsPosition: true, payloadOpen: null }),
  ).toThrow('Position-reporting valves');
});
