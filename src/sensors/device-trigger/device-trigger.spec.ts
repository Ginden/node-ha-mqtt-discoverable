import { expect, suite, test } from 'vitest';
import { DeviceInfo } from '../../device-info';
import { mqttTestContext } from '../../testing/mqtt-client';
import { DeviceTrigger } from './device-trigger';
import { DeviceTriggerInfo } from './device-trigger-info';

const remote = () => DeviceInfo.create({ name: 'Remote', identifiers: ['remote-1'] });

suite('device trigger configuration', () => {
  test('accepts a device, type and subtype without a unique ID', () => {
    const info = DeviceTriggerInfo.create({
      name: 'Button 1',
      device: remote(),
      type: 'button_short_press',
      subtype: 'button_1',
    });

    expect(info.modelDump()).toMatchObject({
      automation_type: 'trigger',
      type: 'button_short_press',
      subtype: 'button_1',
      device: { identifiers: ['remote-1'] },
    });
    expect(info.modelDump()).not.toHaveProperty('unique_id');
  });

  test('rejects a trigger without a device before anything is published', () => {
    expect(() =>
      DeviceTriggerInfo.create({ name: 'Orphan', type: 'button_short_press', subtype: 'button_1' }),
    ).toThrow(TypeError);
  });
});

suite('device trigger events', () => {
  function triggerFor(payload?: string) {
    const { client, manager } = mqttTestContext();
    const trigger = new DeviceTrigger(
      manager,
      DeviceTriggerInfo.create({
        name: 'Button 1',
        device: remote(),
        type: 'button_short_press',
        subtype: 'button_1',
        payload,
      }),
    );
    return { client, trigger };
  }

  function eventPublications(client: ReturnType<typeof mqttTestContext>['client'], topic: unknown) {
    return client.publishAsync.mock.calls.filter(([published]) => published === topic);
  }

  test('publishes the configured match payload to the advertised topic without retention', async () => {
    const { client, trigger } = triggerFor('pressed');

    await trigger.trigger();

    const topic = trigger.generateConfig().topic;
    expect(eventPublications(client, topic)).toEqual([[topic, 'pressed', { retain: false }]]);
  });

  test('publishes an explicit payload instead of the configured filter', async () => {
    const { client, trigger } = triggerFor('pressed');

    await trigger.trigger('held');

    const topic = trigger.generateConfig().topic;
    expect(eventPublications(client, topic)).toEqual([[topic, 'held', { retain: false }]]);
  });

  test('publishes an event for a trigger without a payload filter', async () => {
    const { client, trigger } = triggerFor();

    await trigger.trigger('anything');

    const topic = trigger.generateConfig().topic;
    expect(trigger.generateConfig()).not.toHaveProperty('payload');
    expect(eventPublications(client, topic)).toEqual([[topic, 'anything', { retain: false }]]);
  });
});
