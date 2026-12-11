import { afterEach, beforeEach, expect, suite, test } from 'vitest';
import { Sensor } from '../sensors/sensor/sensor';
import { SensorInfo } from '../sensors/sensor/sensor-info';
import { TestMqttBroker } from '../testing/mqtt-broker';
import { HaDiscoverableManager } from './ha-discoverables-manager';
import { HaDiscoverableMqttSettings } from './ha-discoverable-mqtt-settings';

// The topic documented in the README: `<statePrefix>/<component>/<entity name>/availability`.
const availabilityTopic = 'hmd/sensor/outdoor_temperature/availability';
const configTopic = 'homeassistant/sensor/outdoor_temperature/config';

suite('manual availability with a caller-supplied MQTT.js client', () => {
  let broker: TestMqttBroker;

  beforeEach(async () => {
    broker = await TestMqttBroker.start();
  });

  afterEach(async () => {
    await broker.close();
  });

  /** Mirrors the README recipe: will configured before connecting, `online` after every (re)connect. */
  async function startSensor() {
    const ha = await broker.probe(availabilityTopic, configTopic);
    const client = await broker.connect({
      reconnectPeriod: 50,
      will: { topic: availabilityTopic, payload: Buffer.from('offline'), qos: 1, retain: true },
    });
    const manager = new HaDiscoverableManager(client, new HaDiscoverableMqttSettings(), true);
    const sensor = new Sensor(manager, SensorInfo.create({ name: 'outdoor_temperature' }));
    sensor.on('connected', () => sensor.setAvailability(true));
    await ha.nextMessage(availabilityTopic, (m) => m.payload === 'online');
    return { client, sensor, ha };
  }

  test('the documented will topic is the availability topic advertised in discovery', async () => {
    const { ha } = await startSensor();

    const config = await ha.nextMessage(configTopic);

    expect(JSON.parse(config.payload)).toMatchObject({ availability_topic: availabilityTopic });
  });

  test('a dropped connection makes the broker publish a retained offline message', async () => {
    const { client } = await startSensor();

    client.stream.destroy();

    // Live subscribers never see the retain flag, so inspect the packet as the broker stored it.
    const offline = await broker.processedPublish(
      availabilityTopic,
      (m) => m.payload === 'offline',
    );
    expect(offline.retain).toBe(true);
  });

  test('publishes online again after the client reconnects', async () => {
    const { client, ha } = await startSensor();
    ha.forgetReceived();

    client.stream.destroy();

    await ha.nextMessage(availabilityTopic, (m) => m.payload === 'offline');
    await ha.nextMessage(availabilityTopic, (m) => m.payload === 'online');
  });

  test('publishing offline before a graceful end leaves offline retained for later subscribers', async () => {
    const { client, sensor } = await startSensor();

    await sensor.setAvailability(false);
    await client.endAsync();

    const lateSubscriber = await broker.probe(availabilityTopic);
    const message = await lateSubscriber.nextMessage(availabilityTopic);
    expect(message).toEqual({ topic: availabilityTopic, payload: 'offline', retain: true });
  });

  test('a graceful end without publishing offline leaves online retained', async () => {
    const { client } = await startSensor();
    await broker.processedPublish(availabilityTopic, (m) => m.payload === 'online');

    await client.endAsync();

    const lateSubscriber = await broker.probe(availabilityTopic);
    const message = await lateSubscriber.nextMessage(availabilityTopic);
    expect(message.payload).toBe('online');
  });
});
