import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connectAsync, IPublishPacket } from 'mqtt';
import { expect, test } from 'vitest';
import { Switch } from '../sensors/switch/switch';
import { SwitchInfo } from '../sensors/switch/switch-info';
import { HaDiscoverableMqttSettings } from './ha-discoverable-mqtt-settings';
import { HaDiscoverableManager } from './ha-discoverables-manager';

const host = '127.0.0.1';

async function availablePort() {
  const reservation = createServer().listen(0, host);
  await once(reservation, 'listening');
  const { port } = reservation.address() as AddressInfo;
  await new Promise<void>((resolve, reject) => {
    reservation.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

// MOSQUITTO_BIN=mosquitto npm run test:integration -- mqtt5-retained-expiry
const mosquitto = process.env.MOSQUITTO_BIN;

test.skipIf(!mosquitto)(
  'MQTT 5 expires retained discovery with a finite interval and keeps discovery without one',
  async ({ onTestFinished }) => {
    const port = await availablePort();
    const directory = await mkdtemp(join(tmpdir(), 'ha-mqtt5-'));
    const config = join(directory, 'mosquitto.conf');
    onTestFinished(() => rm(directory, { recursive: true, force: true }));
    await writeFile(
      config,
      `listener ${port} ${host}\nallow_anonymous true\npersistence false\nlog_dest stderr\n`,
    );

    const broker = spawn(mosquitto!, ['-c', config], { stdio: ['ignore', 'ignore', 'pipe'] });
    const closed = new Promise((resolve) => broker.once('close', resolve));
    onTestFinished(async () => {
      broker.kill('SIGKILL');
      await closed;
    });
    let logs = '';
    broker.stderr.setEncoding('utf8').on('data', (data: string) => (logs += data));
    broker.on('error', (error) => (logs += error.message));
    // Check this process reported successful startup before connecting to the released port.
    await expect.poll(() => logs, { timeout: 3000 }).toMatch(/mosquitto version .* running/);

    const url = `mqtt://${host}:${port}`;
    const options = { protocolVersion: 5 as const, reconnectPeriod: 0, connectTimeout: 2000 };
    const publisher = await connectAsync(url, options);
    onTestFinished(() => publisher.endAsync(true));
    const probe = await connectAsync(url, options);
    onTestFinished(() => probe.endAsync(true));

    const expirySeconds = 2;
    const publishDiscovery = (name: string, expiry: number | null) => {
      const settings = new HaDiscoverableMqttSettings('hmd', 'homeassistant', null, expiry);
      const manager = new HaDiscoverableManager(publisher, settings);
      const entity = new Switch(SwitchInfo.create({ name }), manager);
      return new Promise<void>((resolve) => entity.once('write-config', () => resolve()));
    };

    await publishDiscovery('permanent', null);
    await publishDiscovery('expiring', expirySeconds);
    // The publisher's PUBACK confirms the broker has processed the preceding QoS 0 discovery.
    await publisher.publishAsync('test/barrier', '', { qos: 1 });

    const received = new Map<string, IPublishPacket>();
    probe.on('message', (topic, _, packet) => received.set(topic, packet));
    async function readRetainedDiscovery() {
      received.clear();
      await probe.subscribeAsync('homeassistant/#');
      // Mosquitto queues QoS 0 retained deliveries before processing this next request.
      await probe.publishAsync('test/barrier', '', { qos: 1 });
      await probe.unsubscribeAsync('homeassistant/#');
      return new Map(received);
    }

    const expiringTopic = 'homeassistant/switch/expiring/config';
    const permanentTopic = 'homeassistant/switch/permanent/config';
    const initial = await readRetainedDiscovery();
    expect(initial.get(permanentTopic)).toMatchObject({ retain: true });
    expect(initial.get(permanentTopic)?.properties?.messageExpiryInterval).toBeUndefined();
    expect(initial.get(expiringTopic)).toMatchObject({ retain: true });
    const deliveredExpiry = initial.get(expiringTopic)?.properties?.messageExpiryInterval;
    expect(deliveredExpiry).toBeGreaterThan(0);
    expect(deliveredExpiry).toBeLessThanOrEqual(expirySeconds);

    await expect
      .poll(async () => [...(await readRetainedDiscovery()).keys()], {
        timeout: 6000,
        interval: 200,
      })
      .toEqual([permanentTopic]);
  },
  12000,
);
