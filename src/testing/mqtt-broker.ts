import { EventEmitter, once } from 'events';
import { AddressInfo, createServer } from 'net';
import { Aedes, Client } from 'aedes';
import { connectAsync, IClientOptions, MqttClient } from 'mqtt';

export type ReceivedMessage = {
  topic: string;
  payload: string;
  retain: boolean;
};

type MessagePredicate = (message: ReceivedMessage) => boolean;

/** Append-only record of messages that can be awaited. */
class MessageLog {
  readonly entries: ReceivedMessage[] = [];
  private readonly appended = new EventEmitter();

  push(message: ReceivedMessage) {
    this.entries.push(message);
    this.appended.emit('appended');
  }

  /** Resolves with the first entry (already recorded or recorded later) on `topic` matching `predicate`. */
  waitFor(
    topic: string,
    predicate: MessagePredicate,
    description: string,
    timeoutMs: number,
  ): Promise<ReceivedMessage> {
    const matches = (m: ReceivedMessage) => m.topic === topic && predicate(m);
    const existing = this.entries.find(matches);
    if (existing) {
      return Promise.resolve(existing);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.appended.off('appended', listener);
        reject(new Error(`No matching message on ${description} within ${timeoutMs}ms`));
      }, timeoutMs);
      const listener = () => {
        const found = this.entries.find(matches);
        if (found) {
          clearTimeout(timer);
          this.appended.off('appended', listener);
          resolve(found);
        }
      };
      this.appended.on('appended', listener);
    });
  }

  clear() {
    this.entries.splice(0);
  }
}

/**
 * MQTT client playing the Home Assistant side of the conversation.
 * Records every message it receives so tests can await specific deliveries.
 */
export class MqttProbe {
  private readonly received = new MessageLog();

  constructor(readonly client: MqttClient) {
    client.on('message', (topic, payload, packet) => {
      this.received.push({ topic, payload: payload.toString('utf8'), retain: packet.retain });
    });
  }

  /** Resolves with the first message delivered on `topic` matching `predicate`. */
  nextMessage(
    topic: string,
    predicate: MessagePredicate = () => true,
    timeoutMs = 2000,
  ): Promise<ReceivedMessage> {
    return this.received.waitFor(topic, predicate, topic, timeoutMs);
  }

  /** Forgets everything received so far, so `nextMessage` only matches later deliveries. */
  forgetReceived() {
    this.received.clear();
  }
}

/**
 * Real MQTT broker (aedes) listening on an ephemeral localhost port.
 * Everything runs in-process; no external infrastructure is touched.
 */
export class TestMqttBroker {
  static async start(): Promise<TestMqttBroker> {
    const broker = await Aedes.createBroker();
    const server = createServer(broker.handle);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    return new TestMqttBroker(broker, server, `mqtt://127.0.0.1:${port}`);
  }

  private readonly clients: MqttClient[] = [];
  /** Every publication from a client, recorded after the broker stored it (including retained state). */
  private readonly published = new MessageLog();

  private constructor(
    readonly broker: Aedes,
    private readonly server: ReturnType<typeof createServer>,
    readonly url: string,
  ) {
    broker.on('publish', (packet, client) => {
      if (!client) {
        return; // $SYS and other broker-originated messages
      }
      this.published.push({
        topic: packet.topic,
        payload: Buffer.from(packet.payload).toString('utf8'),
        retain: packet.retain,
      });
    });
  }

  async connect(options: IClientOptions = {}): Promise<MqttClient> {
    const client = await connectAsync(this.url, { reconnectPeriod: 0, ...options });
    this.clients.push(client);
    return client;
  }

  /** Connects a client subscribed to `topics`; resolves once the broker acknowledged the subscription. */
  async probe(...topics: string[]): Promise<MqttProbe> {
    const client = await this.connect();
    const probe = new MqttProbe(client);
    await client.subscribeAsync(topics, { qos: 1 });
    return probe;
  }

  /** Resolves when the broker has processed a subscription to `topic`. */
  subscribedTo(topic: string): Promise<Client> {
    return new Promise((resolve) => {
      const listener = (subscriptions: { topic: string }[], client: Client) => {
        if (subscriptions.some((s) => s.topic === topic)) {
          this.broker.off('subscribe', listener);
          resolve(client);
        }
      };
      this.broker.on('subscribe', listener);
    });
  }

  /**
   * Resolves once the broker has fully processed a client publication on `topic` matching `predicate`.
   * Retained messages are stored by then, so later subscribers are guaranteed to see them.
   */
  processedPublish(
    topic: string,
    predicate: MessagePredicate = () => true,
    timeoutMs = 2000,
  ): Promise<ReceivedMessage> {
    return this.published.waitFor(topic, predicate, `broker topic ${topic}`, timeoutMs);
  }

  /** Topics currently holding a retained message on the broker. */
  async retainedTopics(pattern: string): Promise<string[]> {
    const topics: string[] = [];
    // aedes types leave `persistence` undeclared; createRetainedStream returns a Readable.
    const { persistence } = this.broker as unknown as {
      persistence: { createRetainedStream(pattern: string): AsyncIterable<{ topic: string }> };
    };
    const stream = persistence.createRetainedStream(pattern);
    for await (const packet of stream) {
      topics.push(packet.topic);
    }
    return topics;
  }

  async close(): Promise<void> {
    await Promise.all(this.clients.map((client) => client.endAsync(true)));
    await new Promise<void>((resolve) => this.broker.close(() => resolve()));
    await new Promise<void>((resolve, reject) =>
      this.server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}
