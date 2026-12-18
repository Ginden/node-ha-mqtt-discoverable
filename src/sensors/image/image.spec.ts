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
