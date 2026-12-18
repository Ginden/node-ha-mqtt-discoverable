import { expect, suite, test } from 'vitest';
import { ZodError } from 'zod';
import { mqttTestContext } from '../../testing/mqtt-client';
import { Switch } from './switch';
import { SwitchInfo } from './switch-info';
import { DeviceInfo } from '../../device-info';

test('serializes switch command and state templates under their Home Assistant keys', () => {
  const info = SwitchInfo.create({
    name: 'Relay',
    payloadOn: 'ON',
    payloadOff: 'OFF',
    commandTemplate: '{"power":"{{ value }}"}',
    valueTemplate: '{{ value_json.power }}',
  });

  expect(info.modelDump()).toEqual({
    component: 'switch',
    name: 'Relay',
    payload_on: 'ON',
    payload_off: 'OFF',
    command_template: '{"power":"{{ value }}"}',
    value_template: '{{ value_json.power }}',
  });
});

test('still requires a unique ID when a switch belongs to a device', () => {
  expect(() =>
    SwitchInfo.create({
      name: 'Relay',
      device: DeviceInfo.create({ name: 'Board', identifiers: ['board-1'] }),
    }),
  ).toThrow('unique_id');
});

suite('suggested entity ID', () => {
  test('publishes a domain-qualified default_entity_id', () => {
    const info = SwitchInfo.create({ name: 'Pump', defaultEntityId: 'switch.pump_controller' });

    expect(info.modelDump()).toMatchObject({ default_entity_id: 'switch.pump_controller' });
    expect(info.modelDump()).not.toHaveProperty('object_id');
  });

  test('migrates a bare objectId to the same default_entity_id', () => {
    const info = SwitchInfo.create({ name: 'Pump', objectId: 'pump_controller' });

    expect(info.modelDump()).toMatchObject({ default_entity_id: 'switch.pump_controller' });
    expect(info.modelDump()).not.toHaveProperty('object_id');
  });

  test('publishes no suggestion when neither setting is given', () => {
    expect(SwitchInfo.create({ name: 'Pump' }).modelDump()).not.toHaveProperty('default_entity_id');
  });

  test('accepts objectId and defaultEntityId that name the same entity', () => {
    const info = SwitchInfo.create({
      name: 'Pump',
      objectId: 'pump_controller',
      defaultEntityId: 'switch.pump_controller',
    });

    expect(info.modelDump()).toMatchObject({ default_entity_id: 'switch.pump_controller' });
  });

  test('rejects objectId and defaultEntityId that name different entities', () => {
    expect(() =>
      SwitchInfo.create({ name: 'Pump', objectId: 'pump', defaultEntityId: 'switch.pump_2' }),
    ).toThrow(TypeError);
  });

  test('rejects a default_entity_id from another domain', () => {
    expect(() => SwitchInfo.create({ name: 'Pump', defaultEntityId: 'light.pump' })).toThrow(
      TypeError,
    );
  });

  test('rejects a default_entity_id without a domain', () => {
    expect(() => SwitchInfo.create({ name: 'Pump', defaultEntityId: 'pump_controller' })).toThrow(
      ZodError,
    );
  });

  test('does not change discovery or state topics', async () => {
    async function publishedTopics(info: SwitchInfo) {
      const { client, manager } = mqttTestContext();
      const entity = new Switch(info, manager);
      await entity.writeConfig();
      const [topic, payload] = client.publishAsync.mock.calls[0];
      return { topic, stateTopic: JSON.parse(String(payload)).state_topic };
    }

    const plain = await publishedTopics(SwitchInfo.create({ name: 'Pump' }));
    const suggested = await publishedTopics(
      SwitchInfo.create({ name: 'Pump', defaultEntityId: 'switch.pump_controller' }),
    );
    const legacy = await publishedTopics(
      SwitchInfo.create({ name: 'Pump', objectId: 'pump_controller' }),
    );

    expect(suggested).toEqual(plain);
    expect(legacy).toEqual(plain);
  });
});
