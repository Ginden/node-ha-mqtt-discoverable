import { afterEach, beforeEach, expect, suite, test } from 'vitest';
import { HaDiscoverableManager } from '../../settings';
import { TestMqttBroker } from '../../testing/mqtt-broker';
import { BinarySensor } from '../binary-sensor/binary-sensor';
import { BinarySensorInfo } from '../binary-sensor/binary-sensor-info';
import { Sensor } from './sensor';
import { SensorInfo } from './sensor-info';

const sensorTypes = [
  {
    component: 'sensor',
    start: (manager: HaDiscoverableManager, expireAfter?: number) => {
      const sensor = new Sensor(manager, SensorInfo.create({ name: 'leak', expireAfter }));
      return () => sensor.updateState('dry');
    },
  },
  {
    component: 'binary_sensor',
    start: (manager: HaDiscoverableManager, expireAfter?: number) => {
      const sensor = new BinarySensor(
        BinarySensorInfo.create({ name: 'leak', expireAfter }),
        manager,
      );
      return () => sensor.switchOff();
    },
  },
];

suite('expiring sensor readings against a real MQTT broker', () => {
  let broker: TestMqttBroker;

  beforeEach(async () => {
    broker = await TestMqttBroker.start();
  });

  afterEach(async () => {
    await broker.close();
  });

  async function startBridge(type: (typeof sensorTypes)[number], expireAfter?: number) {
    const manager = new HaDiscoverableManager(await broker.connect());
    return type.start(manager, expireAfter);
  }

  test.each(sensorTypes)(
    'a $component reading with a positive expiry is not replayed to a later subscriber',
    async (type) => {
      const stateTopic = `hmd/${type.component}/leak/state`;
      const publish = await startBridge(type, 30);

      await publish();
      await broker.processedPublish(stateTopic, (m) => m.payload !== '');

      expect(await broker.retainedTopics(stateTopic)).toEqual([]);
    },
  );

  test.each(
    sensorTypes.flatMap((type) => [0, undefined].map((expireAfter) => ({ ...type, expireAfter }))),
  )('a $component reading with expiry $expireAfter stays retained', async (type) => {
    const stateTopic = `hmd/${type.component}/leak/state`;
    const publish = await startBridge(type, type.expireAfter);

    await publish();
    await broker.processedPublish(stateTopic, (m) => m.payload !== '');

    expect(await broker.retainedTopics(stateTopic)).toEqual([stateTopic]);
  });

  test.each(sensorTypes)(
    'a $component with expiry clears a reading retained by an earlier version',
    async (type) => {
      const stateTopic = `hmd/${type.component}/leak/state`;
      const old = await broker.connect();
      await old.publishAsync(stateTopic, 'stale', { retain: true, qos: 1 });
      const publish = await startBridge(type, 30);

      await publish();
      await broker.processedPublish(stateTopic, (m) => m.payload !== '' && m.payload !== 'stale');

      expect(await broker.retainedTopics(stateTopic)).toEqual([]);
    },
  );

  test.each(sensorTypes)(
    'a restarted $component bridge keeps discovery and delivers new readings',
    async (type) => {
      const stateTopic = `hmd/${type.component}/leak/state`;
      const configTopic = `homeassistant/${type.component}/leak/config`;
      await (
        await startBridge(type, 30)
      )();
      await broker.processedPublish(stateTopic, (m) => m.payload !== '');

      const publish = await startBridge(type, 30);
      const ha = await broker.probe(configTopic, stateTopic);
      expect(await ha.nextMessage(configTopic)).toMatchObject({ retain: true });

      await publish();
      const reading = await ha.nextMessage(stateTopic, (m) => m.payload !== '');
      expect(reading.retain).toBe(false);
    },
  );
});
