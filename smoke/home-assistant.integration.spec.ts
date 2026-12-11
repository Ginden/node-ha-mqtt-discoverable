import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, test } from 'vitest';
import {
  Cover,
  CoverInfo,
  HaDiscoverableManager,
  HaDiscoverableMqttSettings,
  Light,
  LightInfo,
  Switch,
  SwitchInfo,
} from '../src';
import { TestMqttBroker } from '../src/testing/mqtt-broker';

test.each([false, true])(
  'Home Assistant renders commands with abbreviated keys set to %s',
  async (abbreviate) => {
    const broker = await TestMqttBroker.start();
    try {
      const client = await broker.connect();
      const settings = new HaDiscoverableMqttSettings();
      settings.abbreviateDiscoveryKeys = abbreviate;
      const manager = new HaDiscoverableManager(client, settings);
      const light = new Light(
        LightInfo.create({
          name: 'lamp',
          optimistic: false,
          stateSchema: 'template',
          commandOnTemplate: 'lamp-on',
          commandOffTemplate: 'lamp-off',
          stateTemplate: '{{ value_json.state | lower }}',
        }),
        manager,
      );
      const relay = new Switch(
        SwitchInfo.create({
          name: 'relay',
          stateTopic: 'office/relay/power',
          payloadOn: 'ON',
          payloadOff: 'OFF',
          valueTemplate: '{{ value_json.power | upper }}',
          commandTemplate: 'relay-{{ value | lower }}',
        }),
        manager,
      );
      const cover = new Cover(
        CoverInfo.create({
          name: 'blind',
          tiltStatusTopic: 'blind/angle',
          tiltStatusTemplate: '{{ value | int + 2 }}',
          tiltCommandTopic: 'blind/rotate',
          tiltCommandTemplate: 'rotate-{{ tilt_position }}',
          positionTopic: 'blind/position',
          positionTemplate: '{{ value | int + 1 }}',
          setPositionTopic: 'blind/lift',
          setPositionTemplate: 'lift-{{ position }}',
        }),
        manager,
      );

      await Promise.all([
        light.switchOn(),
        client.publishAsync('office/relay/power', '{"power":"off"}', { retain: true }),
        cover.open(),
        cover.setPosition(41),
        cover.setTiltPosition(25),
      ]);
      await promisify(execFile)('python', [`${__dirname}/check.py`, new URL(broker.url).port], {
        timeout: 45000,
        env: { PATH: process.env.PATH },
      });
      for (const [topic, payload] of [
        [light.commandTopic, 'lamp-off'],
        [relay.commandTopic, 'relay-on'],
        ['blind/lift', 'lift-75'],
        ['blind/rotate', 'rotate-60'],
      ]) {
        expect(await broker.processedPublish(topic)).toMatchObject({ payload });
      }
    } finally {
      await broker.close();
    }
  },
  60000,
);
