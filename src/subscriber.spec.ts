import type { JsonValue } from 'type-fest';
import { expectTypeOf, test } from 'vitest';
import type {
  Camera,
  CameraInfo,
  Climate,
  ClimateInfo,
  Cover,
  CoverInfo,
  InfraredCommand,
  InfraredEmitter,
  InfraredEmitterInfo,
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
  expectTypeOf<typeof Camera.prototype.on<'command.raw'>>()
    .parameter(1)
    .parameters.toEqualTypeOf<[Buffer, Camera, string, MessageDetails<CameraInfo>]>();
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
