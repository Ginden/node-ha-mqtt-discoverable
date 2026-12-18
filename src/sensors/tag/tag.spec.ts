import { expect, test } from 'vitest';
import { TagScanner, TagScannerInfo } from '../index';
import { mqttTestContext } from '../../testing/mqtt-client';
import { DeviceInfo } from '../../device-info';

test('discovers a scanner with topic and publishes scans without retention', async () => {
  const { client, manager } = mqttTestContext();
  const scanner = new TagScanner(
    TagScannerInfo.create({ name: 'Reader', topic: 'reader/tags' }),
    manager,
  );
  await scanner.scan('04-A1-B2');
  expect(scanner.generateConfig()).toEqual({ topic: 'reader/tags' });
  expect(client.publishAsync).toHaveBeenCalledWith(
    'homeassistant/tag/Reader/config',
    '{"topic":"reader/tags"}',
    expect.objectContaining({ retain: true }),
  );
  expect(client.publishAsync).toHaveBeenLastCalledWith('reader/tags', '04-A1-B2', {
    retain: false,
  });
});

test('registers a device-associated scanner without a unique ID', async () => {
  const { client, manager } = mqttTestContext();
  const scanner = new TagScanner(
    TagScannerInfo.create({
      name: 'Door reader',
      topic: 'door/tags',
      device: DeviceInfo.create({ name: 'Door', identifiers: ['door-1'] }),
    }),
    manager,
  );

  await scanner.writeConfig();

  expect(JSON.parse(String(client.publishAsync.mock.calls[0][1]))).toEqual({
    topic: 'door/tags',
    device: { name: 'Door', identifiers: ['door-1'] },
  });
});
