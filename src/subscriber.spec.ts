import type { JsonValue } from 'type-fest';
import { setImmediate } from 'timers/promises';
import { expect, expectTypeOf, test, vi } from 'vitest';
import {
  Button,
  ButtonInfo,
  Fan,
  FanInfo,
  Light,
  LightInfo,
  Select,
  SelectInfo,
  Switch,
  SwitchInfo,
  Text,
  TextInfo,
} from './index';
import { mqttTestContext } from './testing/mqtt-client';
import type {
  HaDiscoverableManager,
  Climate,
  ClimateInfo,
  Cover,
  CoverInfo,
  InfraredCommand,
  InfraredEmitter,
  InfraredEmitterInfo,
  LightState,
  MessageDetails,
  Number,
  NumberInfo,
  Subscriber,
  SubscriberEvents,
} from './index';

test('number commands require narrowing before using the payload as a number', () => {
  type Command = (
    payload: JsonValue,
    sensor: Number,
    topic: string,
    details: MessageDetails<NumberInfo>,
  ) => unknown;
  expectTypeOf<typeof Number.prototype.withCommand>().parameter(0).toEqualTypeOf<Command>();
  expectTypeOf<typeof Number.prototype.on<'command.json'>>()
    .parameter(1)
    .parameters.toEqualTypeOf<Parameters<Command>>();
  expectTypeOf<typeof Number.prototype.withCommand>()
    .parameter(0)
    .parameter(0)
    .not.toMatchTypeOf<number>();
});

test('topic subscribers retain the concrete sensor and expected JSON types', () => {
  expectTypeOf<typeof Cover.prototype.on<'command.json'>>()
    .parameter(1)
    .parameters.toEqualTypeOf<[JsonValue, Cover, string, MessageDetails<CoverInfo>]>();
  expectTypeOf<InfraredEmitter['withCommand']>()
    .parameter(0)
    .parameters.toEqualTypeOf<
      [InfraredCommand, InfraredEmitter, string, MessageDetails<InfraredEmitterInfo>]
    >();
});

test('text and binary callbacks retain their wire types', () => {
  expectTypeOf<typeof Climate.prototype.on<'command.string'>>()
    .parameter(1)
    .parameters.toEqualTypeOf<[string, Climate, string, MessageDetails<ClimateInfo>]>();
  expectTypeOf<typeof Number.prototype.on<'command.raw'>>()
    .parameter(1)
    .parameters.toEqualTypeOf<[Buffer, Number, string, MessageDetails<NumberInfo>]>();
});

test('custom subscribers can still supply all four generic arguments', () => {
  interface Events extends SubscriberEvents<number, Number, NumberInfo> {
    reset: [];
  }
  type Custom = Subscriber<NumberInfo, number, Number, Events>;
  expectTypeOf<Custom['withCommand']>()
    .parameter(0)
    .parameters.toEqualTypeOf<[number, Number, string, MessageDetails<NumberInfo>]>();
});

test('withCommand callbacks are typed after the entity command format', () => {
  expectTypeOf<Fan['withCommand']>()
    .parameter(0)
    .parameters.toEqualTypeOf<[string, Fan, string, MessageDetails<FanInfo>]>();
  expectTypeOf<Light['withCommand']>()
    .parameter(0)
    .parameters.toEqualTypeOf<[LightState, Light, string, MessageDetails<LightInfo>]>();
});

test('a default fan delivers its text command once through withCommand', async () => {
  const { client, manager } = mqttTestContext();
  const fan = new Fan(FanInfo.create({ name: 'Ceiling' }), manager);
  const handler = vi.fn();
  fan.withCommand(handler);
  await fan.subscribe();

  client.emit('message', fan.commandTopic, Buffer.from('ON'), {});
  await setImmediate();

  expect(handler).toHaveBeenCalledExactlyOnceWith('ON', fan, fan.commandTopic, expect.anything());
});

test('a JSON light delivers the parsed command through withCommand', async () => {
  const { client, manager } = mqttTestContext();
  const light = new Light(
    LightInfo.create({ name: 'Lamp', optimistic: false, brightness: true }),
    manager,
  );
  const handler = vi.fn();
  light.withCommand(handler);
  await light.subscribe();

  client.emit('message', light.commandTopic, Buffer.from('{"state":"ON","brightness":128}'), {});
  await setImmediate();

  expect(handler).toHaveBeenCalledExactlyOnceWith(
    { state: 'ON', brightness: 128 },
    light,
    light.commandTopic,
    expect.anything(),
  );
});

test.each([
  {
    entity: 'button',
    payload: '"PRESS"',
    command: 'PRESS',
    create: (m: HaDiscoverableManager) => new Button(ButtonInfo.create({ name: 'B' }), m),
  },
  {
    entity: 'switch',
    payload: '"ON"',
    command: 'ON',
    create: (m: HaDiscoverableManager) => new Switch(SwitchInfo.create({ name: 'S' }), m),
  },
  {
    entity: 'text',
    payload: '123',
    command: '123',
    create: (m: HaDiscoverableManager) => new Text(TextInfo.create({ name: 'T' }), m),
  },
  {
    entity: 'select',
    payload: 'quiet',
    command: 'quiet',
    create: (m: HaDiscoverableManager) =>
      new Select(SelectInfo.create({ name: 'S', options: ['quiet'] }), m),
  },
])('a $entity delivers its default command payload through withCommand', async (example) => {
  const { client, manager } = mqttTestContext();
  const entity = example.create(manager);
  const handler = vi.fn();
  entity.withCommand(handler);
  await entity.subscribe();

  client.emit('message', entity.commandTopic, Buffer.from(example.payload), {});
  await setImmediate();

  expect(handler).toHaveBeenCalledExactlyOnceWith(
    example.command,
    entity,
    entity.commandTopic,
    expect.anything(),
  );
});
