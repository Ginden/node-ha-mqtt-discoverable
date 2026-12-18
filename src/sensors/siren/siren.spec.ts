import { expect, expectTypeOf, test, vi } from 'vitest';
import { setImmediate } from 'timers/promises';
import { Siren, SirenCommand, SirenInfo } from '../index';
import type { MessageDetails } from '../../index';
import { mqttTestContext } from '../../testing/mqtt-client';

test('uses custom power payloads unless explicit state payloads override them', async () => {
  const { client, manager } = mqttTestContext();
  const siren = new Siren(
    SirenInfo.create({
      name: 'Siren',
      payloadOn: '1',
      payloadOff: '0',
      stateOff: 'silent',
      availableTones: ['alarm', 2],
      supportDuration: true,
    }),
    manager,
  );
  siren.retainState = false;
  await siren.switchOn();
  await siren.switchOff();
  expect(client.publishAsync).toHaveBeenCalledWith('hmd/siren/Siren/state', '1', { retain: false });
  expect(client.publishAsync).toHaveBeenLastCalledWith('hmd/siren/Siren/state', 'silent', {
    retain: false,
  });
  expect(siren.generateConfig()).toMatchObject({
    available_tones: ['alarm', 2],
    support_duration: true,
  });
});

test('withCommand is typed as a siren command object or template text', () => {
  expectTypeOf<Siren['withCommand']>()
    .parameter(0)
    .parameters.toEqualTypeOf<[SirenCommand | string, Siren, string, MessageDetails<SirenInfo>]>();
});

test.each([
  { case: 'off', payload: '{"state":"OFF"}', command: { state: 'OFF' } },
  {
    case: 'on with action parameters',
    payload: '{"state":"ON","tone":"alarm","duration":10,"volume_level":0.5}',
    command: { state: 'ON', tone: 'alarm', duration: 10, volume_level: 0.5 },
  },
])('an untemplated siren delivers the $case JSON command as an object', async (example) => {
  const { client, manager } = mqttTestContext();
  const siren = new Siren(
    SirenInfo.create({ name: 'Siren', supportDuration: true, supportVolumeSet: true }),
    manager,
  );
  const handler = vi.fn();
  siren.withCommand(handler);
  await siren.subscribe();

  client.emit('message', siren.commandTopic, Buffer.from(example.payload), {});
  await setImmediate();

  expect(handler).toHaveBeenCalledExactlyOnceWith(
    example.command,
    siren,
    'hmd/siren/Siren/state/command',
    expect.anything(),
  );
});

test('a siren with a plain-text template delivers the rendered text', async () => {
  const { client, manager } = mqttTestContext();
  const siren = new Siren(
    SirenInfo.create({ name: 'Siren', commandTemplate: '{{ value }}' }),
    manager,
  );
  const handler = vi.fn();
  siren.withCommand(handler);
  await siren.subscribe();

  client.emit('message', siren.commandTopic, Buffer.from('ON'), {});
  await setImmediate();

  expect(handler).toHaveBeenCalledExactlyOnceWith(
    'ON',
    siren,
    'hmd/siren/Siren/state/command',
    expect.anything(),
  );
});
