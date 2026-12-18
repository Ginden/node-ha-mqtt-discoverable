import { afterEach, beforeEach, expect, suite, test } from 'vitest';
import { HaDiscoverableManager } from '../settings';
import { TestMqttBroker } from '../testing/mqtt-broker';
import { Climate } from './climate/climate';
import { ClimateInfo } from './climate/climate-info';
import { Fan } from './fan/fan';
import { FanInfo } from './fan/fan-info';

const modeTopic = 'hmd/climate/Living/state/mode';
const temperatureTopic = 'hmd/climate/Living/state/temperature';
const currentTemperatureTopic = 'living/climate/current';
const fanPercentageTopic = 'living/fan/speed';

suite('removing entities with named feedback channels from a real MQTT broker', () => {
  let broker: TestMqttBroker;

  beforeEach(async () => {
    broker = await TestMqttBroker.start();
  });

  afterEach(async () => {
    await broker.close();
  });

  async function startEntities(currentTemperature = currentTemperatureTopic) {
    const manager = new HaDiscoverableManager(await broker.connect());
    const climate = new Climate(
      ClimateInfo.create({
        name: 'Living',
        modes: ['off', 'heat'],
        currentTemperatureTopic: currentTemperature,
      }),
      manager,
    );
    const fan = new Fan(
      FanInfo.create({ name: 'Living', percentageStateTopic: fanPercentageTopic }),
      manager,
    );
    return { climate, fan };
  }

  /** Resolves once the broker processed the entity's last removal publication. */
  function removed(component: string) {
    return broker.processedPublish(`hmd/${component}/Living/attributes`, (m) => m.payload === '');
  }

  async function seedRetained(topic: string, payload: string) {
    const other = await broker.connect();
    await other.publishAsync(topic, payload, { retain: true, qos: 1 });
  }

  test('a later subscriber receives none of the removed entities’ retained feedback', async () => {
    const { climate, fan } = await startEntities();
    await climate.setMode('heat');
    await climate.setTemperature(21);
    await climate.setCurrentTemperature(19.5);
    await fan.setPercentage(40);
    const written = [modeTopic, temperatureTopic, currentTemperatureTopic, fanPercentageTopic];
    for (const topic of written) await broker.processedPublish(topic, (m) => m.payload !== '');

    await climate.unregister();
    await fan.unregister();
    await removed('climate');
    await removed('fan');

    for (const topic of written) {
      expect(await broker.retainedTopics(topic)).toEqual([]);
    }
  });

  test('removal after a restart clears generated channels left by the previous process', async () => {
    await seedRetained(modeTopic, 'heat');
    const { climate } = await startEntities();

    await climate.unregister();
    await removed('climate');

    expect(await broker.retainedTopics(modeTopic)).toEqual([]);
  });

  test('removal leaves shared telemetry and another entity’s feedback intact', async () => {
    const sharedTemperature = 'house/temperature';
    const otherMode = 'hmd/climate/Bedroom/state/mode';
    await seedRetained(sharedTemperature, '20.5');
    await seedRetained(otherMode, 'off');
    const { climate } = await startEntities(sharedTemperature);

    await climate.unregister();
    await removed('climate');

    expect(await broker.retainedTopics(sharedTemperature)).toEqual([sharedTemperature]);
    expect(await broker.retainedTopics(otherMode)).toEqual([otherMode]);
  });
});
