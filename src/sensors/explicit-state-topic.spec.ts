import { EventEmitter } from 'events';
import { expect, suite, test, vi } from 'vitest';
import { HaDiscoverableManager } from '../settings';
import { Subscriber } from '../subscriber';
import { EntityInfo } from '../entity-info';
import { Cover } from './cover/cover';
import { CoverInfo } from './cover/cover-info';
import { DateInfo } from './date/date-info';
import { MqttDate } from './date/mqtt-date';
import { DateTime } from './date-time/date-time';
import { DateTimeInfo } from './date-time/date-time-info';
import { Light } from './light/light';
import { LightInfo } from './light/light-info';
import { Number } from './number/number';
import { NumberInfo } from './number/number-info';
import { Select } from './select/select';
import { SelectInfo } from './select/select-info';
import { Switch } from './switch/switch';
import { SwitchInfo } from './switch/switch-info';
import { Time } from './time/time';
import { TimeInfo } from './time/time-info';

class FakeMqttClient extends EventEmitter {
  connected = false;
  publishAsync = vi.fn(async (...args: [string, string | Buffer, unknown?]) => {
    void args;
  });
  subscribeAsync = vi.fn(async (...args: [string, unknown?]) => {
    void args;
    return [];
  });
}

type Case = {
  component: string;
  create: (
    stateTopic: string | undefined,
    manager: HaDiscoverableManager,
  ) => Pick<Subscriber<EntityInfo>, 'generateConfig' | 'subscribe' | 'unregister'>;
  /** The entity's public state method, where one exists. */
  publish?: (entity: never) => Promise<unknown>;
  payload?: string;
};

const cases: Case[] = [
  {
    component: 'switch',
    create: (stateTopic, m) => new Switch(SwitchInfo.create({ name: 'Ent', stateTopic }), m),
    publish: (e: Switch) => e.switchOn(),
    payload: '"ON"',
  },
  {
    component: 'cover',
    create: (stateTopic, m) => new Cover(CoverInfo.create({ name: 'Ent', stateTopic }), m),
    publish: (e: Cover) => e.open(),
    payload: 'open',
  },
  {
    component: 'light',
    create: (stateTopic, m) =>
      new Light(LightInfo.create({ name: 'Ent', stateTopic, optimistic: false }), m),
    publish: (e: Light) => e.switchOn(),
    payload: JSON.stringify({ state: 'ON' }),
  },
  {
    component: 'number',
    create: (stateTopic, m) => new Number(NumberInfo.create({ name: 'Ent', stateTopic }), m),
    publish: (e: Number) => e.setValue(42),
    payload: '42',
  },
  {
    component: 'select',
    create: (stateTopic, m) =>
      new Select(SelectInfo.create({ name: 'Ent', stateTopic, options: ['a', 'b'] }), m),
    publish: (e: Select) => e.setSelectedOption('b'),
    payload: 'b',
  },
  {
    component: 'date',
    create: (stateTopic, m) => new MqttDate(DateInfo.create({ name: 'Ent', stateTopic }), m),
    publish: (e: MqttDate) => e.setDate('2026-05-08'),
    payload: '2026-05-08',
  },
  {
    component: 'time',
    create: (stateTopic, m) => new Time(TimeInfo.create({ name: 'Ent', stateTopic }), m),
    publish: (e: Time) => e.setTime('14:15:16'),
    payload: '14:15:16',
  },
  {
    component: 'datetime',
    create: (stateTopic, m) => new DateTime(DateTimeInfo.create({ name: 'Ent', stateTopic }), m),
    publish: (e: DateTime) => e.setDateTime('2026-05-08T14:15:16Z'),
    payload: '2026-05-08T14:15:16Z',
  },
];

const variants = cases.flatMap((c) => [
  { ...c, kind: 'default', override: undefined, expected: `hmd/${c.component}/Ent/state` },
  { ...c, kind: 'explicit', override: 'custom/feedback', expected: 'custom/feedback' },
]);

function setup({ create, override }: (typeof variants)[number]) {
  const client = new FakeMqttClient();
  const entity = create(override, new HaDiscoverableManager(client as never));
  return { client, entity, config: entity.generateConfig() };
}

suite('explicit state topics', () => {
  test.each(variants)('$component advertises the $kind state topic', (variant) => {
    expect(setup(variant).config.state_topic).toBe(variant.expected);
  });

  test.each(variants)(
    '$component subscribes to its advertised command topic with the $kind state topic',
    async (variant) => {
      const { client, entity, config } = setup(variant);
      await entity.subscribe();
      expect(client.subscribeAsync.mock.calls.map(([topic]) => topic)).toContain(
        config.command_topic,
      );
    },
  );

  test.each(variants.filter((v) => v.publish))(
    '$component publishes feedback to the $kind state topic',
    async (variant) => {
      const { client, entity } = setup(variant);
      await variant.publish!(entity as never);
      expect(client.publishAsync).toHaveBeenCalledWith(variant.expected, variant.payload, {
        retain: true,
      });
    },
  );

  test.each(variants)(
    '$component clears retained state on the $kind state topic on removal',
    async (variant) => {
      const { client, entity } = setup(variant);
      await entity.unregister();
      expect(client.publishAsync).toHaveBeenCalledWith(variant.expected, '', { retain: true });
    },
  );

  test.each(variants.filter((v) => v.component !== 'cover' && v.kind === 'explicit'))(
    '$component keeps the generated command topic when the state topic is explicit',
    (variant) => {
      expect(setup(variant).config.command_topic).toBe(
        `hmd/${variant.component}/Ent/state/command`,
      );
    },
  );
});
