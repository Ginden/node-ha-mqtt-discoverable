import { EventEmitter } from 'events';
import { setImmediate } from 'timers/promises';
import { inspect } from 'util';
import { expect, suite, test, vi } from 'vitest';
import { AlarmControlPanel, AlarmControlPanelInfo, Text, TextInfo } from '../sensors';
import { DiscoverableLogger } from './discoverable-logger';
import { HaDiscoverableManager } from './ha-discoverables-manager';

const PIN = '4711-secret-pin';
const PASSWORD = 'hunter2-secret-password';

function setup() {
  const client = Object.assign(new EventEmitter(), {
    connected: false,
    publishAsync: vi.fn(async (topic: string, payload: string | Buffer, options?: unknown) => {
      void [topic, payload, options];
    }),
    subscribeAsync: vi.fn(async (topic: string, options?: unknown) => {
      void [topic, options];
      return [];
    }),
  });
  const calls: [level: string, ...args: unknown[]][] = [];
  const capture =
    (level: string) =>
    (...args: unknown[]) =>
      void calls.push([level, ...args]);
  const logger: DiscoverableLogger = {
    debug: capture('debug'),
    info: capture('info'),
    warn: capture('warn'),
    error: capture('error'),
  };
  const manager = new HaDiscoverableManager(client as never, undefined, false, logger);
  const logged = () => inspect(calls, { depth: null });
  const warnings = () =>
    calls.filter(([level]) => level === 'warn').map((call) => inspect(call, { depth: null }));
  const sent = (topic: string) =>
    client.publishAsync.mock.calls.filter(([t]) => t === topic).map(([, p]) => String(p));
  return { client, manager, logged, warnings, sent };
}

async function connect(client: ReturnType<typeof setup>['client']) {
  client.connected = true;
  client.emit('connect');
  await setImmediate();
}

suite('logging keeps credentials out', () => {
  test('alarm code is sent in discovery but never logged on registration or rediscovery', async () => {
    const { client, manager, logged, sent } = setup();
    new AlarmControlPanel(AlarmControlPanelInfo.create({ name: 'Alarm', code: PIN }), manager);

    await connect(client);
    client.emit('message', manager.mqttSettings.haStatusTopic!, Buffer.from('online'), {});
    await setImmediate();

    const configs = sent('homeassistant/alarm_control_panel/Alarm/config');
    expect(configs).toHaveLength(2);
    for (const config of configs) expect(JSON.parse(config)).toMatchObject({ code: PIN });
    expect(logged()).not.toContain(PIN);
  });

  test('password-mode text is published and received but never logged', async () => {
    const { client, manager, logged, sent } = setup();
    const text = new Text(TextInfo.create({ name: 'Secret', mode: 'password' }), manager);
    const received = vi.fn();
    text.on('command.string', received);
    await connect(client);

    await text.setText(PASSWORD);
    // Not valid JSON, so this also exercises the parse-failure path.
    client.emit('message', text.commandTopic, Buffer.from(PASSWORD), {});
    await setImmediate();

    expect(sent('hmd/text/Secret/state')).toEqual([PASSWORD]);
    expect(received).toHaveBeenCalledWith(PASSWORD, text, text.commandTopic, expect.anything());
    expect(logged()).not.toContain(PASSWORD);
  });

  test('a failed discovery publication logs the config topic', async () => {
    const { client, manager, warnings } = setup();
    const text = new Text(TextInfo.create({ name: 'Secret', mode: 'password' }), manager);
    client.publishAsync.mockRejectedValueOnce(new Error('broker gone'));

    await expect(text.writeConfig()).rejects.toThrow();

    const [warning, ...rest] = warnings();
    expect(rest).toEqual([]);
    expect(warning).toContain('homeassistant/text/Secret/config');
    expect(warning).toContain('broker gone');
  });

  test('a failed state publication logs the state topic but not the value', async () => {
    const { client, manager, logged, warnings } = setup();
    const text = new Text(TextInfo.create({ name: 'Secret', mode: 'password' }), manager);
    await text.writeConfig();
    client.publishAsync.mockRejectedValueOnce(new Error('broker gone'));

    await expect(text.setText(PASSWORD)).rejects.toThrow();

    const [warning, ...rest] = warnings();
    expect(rest).toEqual([]);
    expect(warning).toContain('hmd/text/Secret/state');
    expect(warning).toContain('broker gone');
    expect(logged()).not.toContain(PASSWORD);
  });
});
