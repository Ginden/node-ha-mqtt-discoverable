import { expect, test } from 'vitest';
import { Image, ImageInfo } from '../index';
import { mqttTestContext } from '../../testing/mqtt-client';
import { publishedDiscovery } from '../../testing/discovery';

const URL = 'https://example.com/picture.png?size=small,square';

test.each([
  { case: 'default', urlTopic: undefined, expected: 'hmd/image/Picture/state' },
  { case: 'explicit', urlTopic: 'picture/url', expected: 'picture/url' },
])('publishes the exact URL to the advertised $case url_topic', async ({ urlTopic, expected }) => {
  const context = mqttTestContext();
  const image = new Image(ImageInfo.create({ name: 'Picture', urlTopic }), context.manager);
  await image.setUrl(URL);

  const config = publishedDiscovery(context, 'image');
  expect(config.url_topic).toBe(expected);
  expect(config).not.toHaveProperty('state_topic');
  const urls = context.client.publishAsync.mock.calls.filter(([t]) => t === config.url_topic);
  expect(urls).toEqual([[expected, URL, { retain: true }]]);
});

test.each([
  { written: true, cleared: true },
  { written: false, cleared: false },
])('removal clears an explicit URL topic only if it was written: $written', async (c) => {
  const { client, manager } = mqttTestContext();
  const image = new Image(ImageInfo.create({ name: 'Snapshot', urlTopic: 'snap/url' }), manager);
  if (c.written) await image.setUrl('https://example.test/a.jpg');

  await image.unregister();

  const cleared = client.publishAsync.mock.calls
    .filter(([, payload]) => payload === '')
    .map(([topic]) => topic);
  expect(cleared.filter((topic) => topic === 'snap/url')).toEqual(c.cleared ? ['snap/url'] : []);
});
