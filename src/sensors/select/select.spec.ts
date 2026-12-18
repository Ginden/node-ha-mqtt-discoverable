import { expect, suite, test } from 'vitest';
import { setImmediate } from 'timers/promises';
import { Select, SelectInfo } from '../index';
import { mqttTestContext } from '../../testing/mqtt-client';
import { publishedDiscovery } from '../../testing/discovery';

const STATE_TOPIC = 'hmd/select/Mode/state';

function createSelect(options: string[] = ['auto']) {
  const context = mqttTestContext();
  const select = new Select(SelectInfo.create({ name: 'Mode', options }), context.manager);
  const statePublications = () =>
    context.client.publishAsync.mock.calls.filter(([topic]) => topic === STATE_TOPIC);
  return { ...context, context, select, statePublications };
}

suite('Select', () => {
  test.each([
    { case: 'several options', options: ['quiet', 'boost'] },
    { case: 'an empty list', options: [] },
    { case: 'a single option', options: ['boost'] },
    { case: 'an option containing a comma', options: ['quiet, low', 'boost'] },
  ])('advertises $case after setOptions', async ({ options }) => {
    const { context, select, statePublications } = createSelect();
    await select.setOptions(options);

    expect(publishedDiscovery(context, 'select').options).toEqual(options);
    expect(statePublications()).toEqual([]);
  });

  test('reports a configured selection on the state topic', async () => {
    const { select, statePublications } = createSelect(['auto', 'boost']);
    await select.setSelectedOption('boost');

    expect(statePublications()).toEqual([[STATE_TOPIC, 'boost', { retain: true }]]);
  });

  test('rejects a selection outside the advertised options without publishing it', async () => {
    const { select, statePublications } = createSelect(['auto']);
    await select.setOptions(['quiet', 'boost']);

    expect(() => select.setSelectedOption('auto')).toThrow(RangeError);
    expect(statePublications()).toEqual([]);
  });

  test('requires an options list for discovery', () => {
    expect(() => SelectInfo.create({ name: 'Mode' })).toThrow();
  });

  test('advertises the latest accepted list after a reconnect', async () => {
    const { client, context, select } = createSelect(['auto']);
    await select.register();
    expect(publishedDiscovery(context, 'select').options).toEqual(['auto']);
    await select.setOptions(['quiet', 'boost']);
    client.publishAsync.mockClear();

    client.emit('connect');
    await setImmediate();

    expect(publishedDiscovery(context, 'select').options).toEqual(['quiet', 'boost']);
  });
});
