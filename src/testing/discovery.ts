import { expect } from 'vitest';
import type { mqttTestContext } from './mqtt-client';

type Context = ReturnType<typeof mqttTestContext>;

/** The latest discovery payload published by the test transport for a component. */
export function publishedDiscovery({ client, manager }: Context, component: string) {
  const prefix = `${manager.mqttSettings.discoveryPrefix}/${component}/`;
  const calls = client.publishAsync.mock.calls.filter(([topic]) => topic.startsWith(prefix));
  expect(calls, `no ${component} discovery was published`).not.toHaveLength(0);
  return JSON.parse(String(calls[calls.length - 1][1])) as Record<string, unknown>;
}

/** Topics subscribed by entities, without the manager's Home Assistant status subscription. */
export function subscribedTopics({ client, manager }: Context) {
  return client.subscribeAsync.mock.calls
    .map(([topic]) => topic)
    .filter((topic) => topic !== manager.mqttSettings.haStatusTopic);
}
