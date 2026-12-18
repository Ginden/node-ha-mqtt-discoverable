# ha-mqtt-discoverable (Node.js)

A Node.js library for Home Assistant MQTT discovery, ported from the original Python [ha-mqtt-discoverable](https://github.com/unixorn/ha-mqtt-discoverable) library. Depends on [`mqtt.js`](https://github.com/mqttjs/MQTT.js) for MQTT support.

## Features

- Publish Home Assistant MQTT discovery messages for sensors, switches, lights, and more
- Automatic topic generation and payload formatting
- Support for dynamic updates and removal of discovered entities

## Installation

```bash
npm install @ginden/ha-mqtt-discoverable
```

### API docs

Automatically generated using [typedoc](https://typedoc.org/) are available through [GitHub Pages](https://ginden.github.io/node-ha-mqtt-discoverable/).

### Usage

`Discoverable` _de facto_ extends built-in `EventEmitter` class (using some indirection).

Command listeners on a `Subscriber` receive `(payload, sensor, topic, details)`. The second argument is the sensor instance. The original MQTT bytes are available as `details.raw`.

- `command.string` receives the UTF-8 string whenever `isBuffer` is false, including for JSON messages.
- `command.json` receives the parsed value when `isBuffer` is false, `parseJson` is true and parsing succeeds.
- `command.raw` receives a `Buffer` when JSON parsing fails or `isBuffer` is true. Buffer mode skips both other events.
- `withCommand(listener)` receives each command once, in the entity's command format: the parsed value when `parseJson` is true (JSON lights, switches and buttons with their default JSON-quoted payloads, numbers, covers, infrared emitters), otherwise the text payload (fans, text, select, and most other entities). A siren delivers Home Assistant's JSON command as a `SirenCommand` object (`{ state, tone?, duration?, volume_level? }`) unless `commandTemplate` or `commandOffTemplate` is set, in which case it delivers the rendered text. Invalid JSON and buffer mode messages only reach `command.raw`.

JSON parsing accepts objects, arrays, strings, numbers, booleans and `null`. The library does not validate the result against the expected command type. Check payloads before applying commands, especially when using custom templates.

All subclasses of `Discoverable` emit the following events:

- `error` - emitted when an error occurs. The payload is the error object.
- `connected` - emitted when the entity is connected to the MQTT broker. The payload is the discoverable itself.
- `write-config` - emitted when the entity is written to the MQTT broker. The payload is `[Discoverable, config: Record<string, any>]`.

Call `await entity.unregister()` to clear retained discovery, state, attributes and optional manual availability. Named feedback channels are cleared too: those the library generated (such as a climate's `…/state/mode`) and any topic the entity has published retained feedback to since it was created. A topic you configured but never published to, such as shared telemetry, is left alone, as are command topics and transient events, tag scans, device triggers and infrared receptions. If removal fails partway, call `unregister()` again to clear the remaining topics. Successful removal stops automatic discovery and command delivery. Use `await entity.register()` to restore the entity. The manager leaves the caller’s MQTT connection and broker subscriptions intact.

Call `await manager.unregisterAll()` before disconnecting to remove all tracked entities. It tries every entity and throws an `AggregateError` on failure. Retry to remove the remaining entities.

### MQTT entity coverage

All MQTT discovery component types are represented, including these additions:

| MQTT component              | Entity class                          | Discovery options                             |
| --------------------------- | ------------------------------------- | --------------------------------------------- |
| Alarm control panel         | `AlarmControlPanel`                   | `AlarmControlPanelInfo`                       |
| Climate / HVAC              | `Climate`                             | `ClimateInfo`                                 |
| Device tracker              | `DeviceTracker`                       | `DeviceTrackerInfo`                           |
| Event                       | `MqttEvent`                           | `EventInfo`                                   |
| Fan                         | `Fan`                                 | `FanInfo`                                     |
| Humidifier                  | `Humidifier`                          | `HumidifierInfo`                              |
| Infrared emitter / receiver | `InfraredEmitter`, `InfraredReceiver` | `InfraredEmitterInfo`, `InfraredReceiverInfo` |
| Lawn mower                  | `LawnMower`                           | `LawnMowerInfo`                               |
| Lock                        | `Lock`                                | `LockInfo`                                    |
| Notify                      | `Notify`                              | `NotifyInfo`                                  |
| Scene                       | `Scene`                               | `SceneInfo`                                   |
| Siren                       | `Siren`                               | `SirenInfo`                                   |
| Tag scanner                 | `TagScanner`                          | `TagScannerInfo`                              |
| Firmware update             | `Update`                              | `UpdateInfo`                                  |
| Vacuum                      | `Vacuum`                              | `VacuumInfo`                                  |
| Valve                       | `Valve`                               | `ValveInfo`                                   |
| Water heater                | `WaterHeater`                         | `WaterHeaterInfo`                             |

These classes take `(info, manager)`. Discovery options use camelCase; MQTT configuration keys use snake_case. State helpers publish device feedback. Handle Home Assistant commands with `command.string`; its third argument identifies the command topic. Infrared emitters parse JSON commands by default. Other new command entities use strings by default; set `parseJson = true` when a command template produces JSON.

Main topics are generated automatically. Climate and water heater entities generate mode, target temperature, and current temperature channels. Humidifiers generate power and target humidity channels. Lawn mowers generate an activity channel, plus a command channel for each control listed in `controls` (`start_mowing`, `pause`, `dock`, `stop`) or set with an explicit `*CommandTopic`. Home Assistant offers only those controls. Configure optional channels explicitly in the corresponding `Info` object before using their state helpers. For example, `setFanMode()` requires `fanModeStateTopic`.

```typescript
import { connect } from 'mqtt';
import {
  Climate,
  ClimateInfo,
  EventInfo,
  HaDiscoverableManager,
  HaDiscoverableMqttSettings,
  MqttEvent,
} from '@ginden/ha-mqtt-discoverable';

const client = connect('mqtt://localhost:1883');
const manager = new HaDiscoverableManager(
  client,
  new HaDiscoverableMqttSettings('hmd', 'homeassistant', 'homeassistant/status'),
);

const climate = new Climate(
  ClimateInfo.create({
    name: 'Office thermostat',
    uniqueId: 'office-thermostat',
    modes: ['off', 'heat'],
    temperatureUnit: 'C',
    temperatureCommandTopic: 'office/target/set',
  }),
  manager,
);

climate.on('command.string', (payload, _entity, topic) => {
  console.log('Device command:', topic, payload);
  // Apply the command to your hardware, then publish its measured state.
});
await climate.setCurrentTemperature(20.5);
await climate.setTemperature(22);
await climate.setMode('heat');

const doorbell = new MqttEvent(
  EventInfo.create({ name: 'Doorbell', uniqueId: 'doorbell-event', eventTypes: ['press'] }),
  manager,
);
await doorbell.trigger('press', { button: 1 });
```

Events, tag scans (`TagScanner.scan()`), and infrared receptions (`InfraredReceiver.receive()`) are never retained. Vacuum and update state objects use Home Assistant's JSON keys, for example `vacuum.updateState({ state: 'cleaning', fan_speed: 'quiet' })` and `update.updateState({ installed_version: '1.0', latest_version: '2.0' })`. Position-reporting valves require `reportsPosition: true`; `setPosition()` uses the configured native position range. Fan `setPercentage()` similarly publishes native speed values, with `speedRangeMin - 1` representing off.

See the [Home Assistant MQTT documentation](https://www.home-assistant.io/integrations/mqtt/) for platform schemas. Available features depend on the Home Assistant version; newer options such as infrared require a version supporting that platform. Unit tests exercise MQTT payloads and routing with a simulated client, and integration tests exercise discovery, state, commands, and removal against a real in-process MQTT broker. An opt-in smoke test checks discovery and commands in Home Assistant Core.

### Switch and light templates

Setting `stateTopic` on a switch, light, number, select, date, time or datetime changes the advertised state topic and where the entity publishes and clears retained state. The command topic stays the same. Fans and covers, which already honored `stateTopic`, keep deriving their command topics from it. If you previously configured a custom topic, check for retained state left on the old default topic.

`SwitchInfo` accepts `commandTemplate` (`command_template`) to format outgoing commands in Home Assistant and `valueTemplate` (`value_template`) to extract the state from incoming MQTT messages. For a device that exchanges JSON power messages, use `'{"power":"{{ value }}"}'` for commands and `'{{ value_json.power }}'` for state. The built-in switch methods publish plain text, so omit this state template when using them. See the [MQTT switch documentation](https://www.home-assistant.io/integrations/switch.mqtt/).

`LightInfo` defaults to the `json` schema. Set `stateSchema: 'template'` and supply both `commandOnTemplate` (`command_on_template`) and `commandOffTemplate` (`command_off_template`) to format commands. For state feedback from the library's JSON state messages, set `stateTemplate` (`state_template`) to `'{{ value_json.state }}'`. For commands that render to plain text, listen for `command.string` and set `parseJson = false` on the entity. See the [MQTT light documentation](https://www.home-assistant.io/integrations/light.mqtt/#template-schema).

### Cover position and tilt

Configure lift and slat feedback independently. For example, with an existing manager and the exported `Cover` and `CoverInfo` classes:

```typescript
const blind = new Cover(
  CoverInfo.create({
    name: 'Office blind',
    positionTopic: 'office/height',
    setPositionTopic: 'office/height/set',
    tiltStatusTopic: 'office/tilt',
    tiltCommandTopic: 'office/tilt/set',
    tiltCommandTemplate: '{"angle": {{ tilt_position }}}',
  }),
  manager,
);
await blind.register();
await blind.setPosition(80);
await blind.setTiltPosition(45);
```

The helpers publish device readings in native units (default 0–100). Set `tiltMin` and `tiltMax` for a different scale. Commands use JSON parsing by default. Use the third event argument to distinguish topics, or set `blind.parseJson = false` for plain text commands.

[Home Assistant MQTT Cover](https://www.home-assistant.io/integrations/cover.mqtt/) uses `valueTemplate` for state, `positionTemplate` and `setPositionTemplate` for lift, and `tiltStatusTemplate` and `tiltCommandTemplate` for tilt. Home Assistant evaluates these templates. Feedback helpers send plain values, so use a separate publisher if a feedback template expects JSON objects. Open, close, and stop use fixed payloads.

### Topic ownership

Discovery and default state topics are built from the device and entity names, with every character outside `[A-Za-z0-9_-]` replaced by `-`. So `Desk Lamp` and `Desk-Lamp` on the same device map to the same topics, even with different `uniqueId` values. While an entity is registered, its discovery topic and every command topic it listens on belong to it. Constructing or re-registering another entity that needs one of those topics throws `TopicCollisionError` before anything is published, and the first entity keeps working. To fix the conflict, rename one entity or give it a different explicit command topic. Several controls of one entity may share a command topic; each incoming message is still delivered once.

### Suggested entity IDs (`defaultEntityId`)

Set `defaultEntityId` to suggest the Home Assistant entity ID. Include the entity's domain, which is its `component`:

```typescript
SwitchInfo.create({ name: 'Pump', uniqueId: 'pump', defaultEntityId: 'switch.pump_controller' });
```

This is published as `default_entity_id`. Home Assistant 2026.4 removed `object_id`, and new releases ignore it in discovery messages.

**Migrating from `objectId`:** `objectId` is deprecated, and it is no longer published as `object_id`. A bare `objectId: 'pump_controller'` on a switch is published as `default_entity_id: 'switch.pump_controller'`, so existing callers get the same ID without code changes. Switch to `defaultEntityId: 'switch.pump_controller'` when you can. If you set both, they must name the same entity ID, or `create()` throws a `TypeError`. A domain that does not match the component also throws. A value without a domain fails validation.

Home Assistant uses the suggestion only when it registers an entity for the first time. An entity it already registered under the same `uniqueId` keeps its current entity ID, including any ID the user renamed it to. It also keeps the ID it got from an earlier `object_id`, or from `name` if your Home Assistant ignored `object_id`. To apply the suggestion to such an entity, rename it in Home Assistant, or delete it and let discovery add it again. Without a `uniqueId`, Home Assistant may apply the suggestion again on restart or reload, if that ID is free.

The setting has no effect on MQTT topics. Discovery and state topics are still built from the device and entity `name`.

### Home Assistant restarts and metadata changes

By default the manager subscribes to `homeassistant/status`, the topic of Home Assistant's default [birth message](https://www.home-assistant.io/integrations/mqtt/#birth-and-last-will-messages). When Home Assistant publishes `online` there, every registered entity re-publishes its discovery config. Messages containing `offline` and any other payload are ignored. If you changed the birth topic in Home Assistant, pass it as the third `HaDiscoverableMqttSettings` argument, or pass `null` to disable the subscription and the republishing entirely.

Versions up to 1.2.0 defaulted to `hass/status`, which Home Assistant does not use unless configured to. To keep that topic, pass `'hass/status'` explicitly.

Changing an entity's non-topic metadata after registration (for example `entity.entity.icon`) does not publish anything by itself. Call `await entity.writeConfig()` to republish the discovery config. The config topic does not change.

### State and command retention

Two separate settings control the MQTT retain flag:

- `entity.retainState` (default `true`) controls whether state, position and other feedback published by the library is retained by the broker. Events, tag scans, device triggers and infrared receptions are never retained.
- The `retain` option of an entity info (for example `FanInfo.retain`) is advertised to Home Assistant, which uses it when publishing commands. A retained command is delivered again to every new subscriber, including your bridge after a restart. Leave it unset unless you want that.

```typescript
const fan = new Fan(FanInfo.create({ name: 'Fan' }), manager); // commands are not retained
fan.retainState = false; // feedback is not retained either
```

Migrating from 1.2: `retain` used to control the retention of feedback for fans, lights and entities with named state channels (cover, climate, valve, lock, siren and others). If you set `retain: false` to stop retaining feedback, replace it with `entity.retainState = false`. If you set `retain: true` to keep feedback, remove it: feedback is retained by default, and `retain: true` makes Home Assistant retain commands.

#### Expiring sensor readings

A `Sensor` or `BinarySensor` with a positive `expireAfter` does not retain its readings, so after a Home Assistant restart the broker cannot replay an old reading as if it were fresh. Home Assistant restores the last state itself while it has not expired. Discovery stays retained, and the next reading makes the sensor available again. Set `sensor.retainState = true` to keep the old behavior.

Migrating from 1.2: earlier versions retained these readings. Before the first unretained reading, each sensor instance clears the retained reading on its state topic once. If a sensor will not publish again soon, clear the old reading yourself, for example with `mosquitto_pub -t 'hmd/sensor/<name>/state' -r -n`.

### Abbreviated discovery keys

On bandwidth-constrained links, opt in to Home Assistant's [discovery abbreviations](https://www.home-assistant.io/integrations/mqtt/#supported-abbreviations-in-mqtt-discovery-messages) with the fifth `HaDiscoverableMqttSettings` argument:

```typescript
const manager = new HaDiscoverableManager(
  client,
  new HaDiscoverableMqttSettings(
    'hmd',
    'homeassistant',
    'homeassistant/status',
    28 * 24 * 60 * 60,
    true,
  ),
);
```

Top-level discovery keys are then published in short form, for example `{"name":"Lamp","uniq_id":"lamp","cmd_t":"…","stat_t":"…","json_attr_t":"…","dev":{…}}` instead of `unique_id`, `command_topic`, `state_topic` and `json_attributes_topic`. Home Assistant expands them back, so the entity is discovered the same way. Only abbreviations Home Assistant currently expands are used; any other key stays in full. Nested objects such as `device` and all values, including topics and templates, are published unchanged. `generateConfig()` and the `write-config` event still use full key names. The option is off by default because full names are easier to debug. Very old Home Assistant releases may not know some newer abbreviations.

### Availability, last will and shutdown

The library does not create or own the MQTT connection, so it cannot set a last will for you. To show an entity as unavailable when the process dies, pass `manualAvailability: true` (third argument of `HaDiscoverableManager`, or the `manualAvailability` property of `withSettings`) and configure the will on your own MQTT.js client, before it connects.

For a `Sensor` with `manualAvailability`, the discovery config includes an `availability_topic` with this layout.

```text
<statePrefix>/<component>/<entity name>/availability                  (no device)
<statePrefix>/<component>/<device name>/<entity name>/availability    (entity with a device)
```

`statePrefix` is the first `HaDiscoverableMqttSettings` argument (`hmd` by default). Every character in a name outside `A-Za-z0-9_-` becomes `-`, so `Outdoor temperature` is `Outdoor-temperature`. `setAvailability(true)` publishes `online` and `setAvailability(false)` publishes `offline`, both retained. These are Home Assistant's default availability payloads, so the config does not override them. Without `manualAvailability`, `setAvailability()` rejects and no `availability_topic` is advertised.

```typescript
import { connectAsync } from 'mqtt';
import {
  HaDiscoverableManager,
  HaDiscoverableMqttSettings,
  Sensor,
  SensorInfo,
} from '@ginden/ha-mqtt-discoverable';

// Entity `outdoor_temperature` with the default `hmd` state prefix, see the topic layout above.
const availabilityTopic = 'hmd/sensor/outdoor_temperature/availability';

const client = await connectAsync('mqtt://localhost:1883', {
  // Published by the broker if this connection is lost without a clean disconnect.
  will: { topic: availabilityTopic, payload: 'offline', qos: 1, retain: true },
});
const manager = new HaDiscoverableManager(client, new HaDiscoverableMqttSettings(), true);
const sensor = new Sensor(manager, SensorInfo.create({ name: 'outdoor_temperature' }));

sensor.on('error', (error) => console.error('Entity error', error));
// `connected` fires after the discovery config is written, on the first connection and on every
// reconnect. The broker has published the will in between, so announce `online` again each time.
sensor.on('connected', () => sensor.setAvailability(true));

async function shutdown() {
  // A clean disconnect does not trigger the will, so publish `offline` yourself first.
  await sensor.setAvailability(false);
  await client.endAsync();
}
process.once('SIGTERM', () => void shutdown());
```

#### Shutdown and connection limits

- The will topic must be known before connecting, so it is written out by hand. If you change the entity name, device name or `statePrefix`, update it too. A mismatch silently leaves the entity `online` after a crash. The `availability_topic` in the retained discovery config is the topic Home Assistant watches.
- `manualAvailability` applies to the whole manager, but a connection has exactly one will. One will covers one entity. For several entities, give each its own client and manager, or accept that a crash leaves the others `online` and publish `offline` for all of them on graceful shutdown.
- The broker publishes the will when it detects the lost connection. A silent network drop may take about 1.5 keepalive intervals to detect.
- `unregister()` and `unregisterAll()` are not a way to mark an entity offline. They clear the retained availability topic together with config and state, and Home Assistant removes the entity.

### Migration notes

Changes that need caller action:

- `LawnMower` no longer generates start, pause and dock command topics by default. Home Assistant offers each control whose topic is advertised, so list the implemented ones: `LawnMowerInfo.create({ name, controls: ['start_mowing', 'pause', 'dock'] })` keeps the previously generated topics (`<state topic>/start/command`, `/pause/command`, `/dock/command`).
- `Update` advertises and subscribes to an install command topic only when `payloadInstall` is set. Without it the entity only reports versions. `commandTopic` without `payloadInstall` is rejected by `UpdateInfo.create()`, because Home Assistant cannot install without a payload.
- `Camera.setTopic(string)` is replaced by `Camera.publishFrame(buffer)`. Home Assistant reads raw image bytes from the camera `topic`, which is now always advertised (generated from the state topic unless `topic` is set). `Camera` no longer subscribes to a command topic and no longer emits `command.*` events. Replace `camera.setTopic(url)` with `camera.publishFrame(await fetchImageBytes(url))`, or use `Image.setUrl(url)` to publish a URL.
- `Image.setUrl()` now publishes to the advertised `url_topic` (generated from the state topic unless `urlTopic` is set) instead of the state topic.
- `SelectInfo.options` is required. `Select.setOptions(list)` now updates the options advertised in discovery (republishing it) instead of writing the list to the state topic. Report the current choice with `select.setSelectedOption(option)`, which throws a `RangeError` for an option that is not advertised.
- `withCommand()` now follows the entity's command format instead of listening only to `command.json`. Fans, text and select entities deliver their text command (before, it never reached `withCommand`). `Text` and `Select` now default to `parseJson = false`, so they no longer emit `command.json`, nor `command.raw` for non-JSON text; listen to `command.string` or `withCommand` instead. Siren `withCommand` callbacks receive `SirenCommand | string`.
- `Vacuum` always advertises `supported_features`. Without an explicit `supportedFeatures` list it advertises Home Assistant's defaults plus `fan_speed` and `send_command` when their topics are set, and it subscribes only to the topics of advertised features. `VacuumInfo.create()` rejects `cleanSegmentsCommandTopic` without `uniqueId`, and an explicit `fan_speed` or `send_command` feature without its topic. Publish segment names with `vacuum.updateState({ state: 'docked', segments: { '1': 'Kitchen' } })`.

### TODO

Quite a lot! While I implemented all features from the original library, there is still a lot to do here.

See [TODO.md](./TODO.md) for a more detailed list.

### Examples

Simple example:

```typescript
import { connect } from 'mqtt';
import {
  HaDiscoverableManager,
  Number as MqttNumber,
  NumberInfo,
} from '@ginden/ha-mqtt-discoverable';

const manager = new HaDiscoverableManager(connect('mqtt://localhost:1883'));
const counter = new MqttNumber(
  NumberInfo.create({ name: 'Counter', uniqueId: 'counter', min: 0, max: 100 }),
  manager,
);

let count = 0;
// Publishes the discovery config and the initial value.
await counter.setValue(count);

// Values set in Home Assistant arrive as commands. Publish them back as the new state.
counter.withCommand(async (payload, sensor) => {
  if (typeof payload !== 'number') return;
  if (payload < sensor.entity.min || payload > sensor.entity.max) return;
  count = payload;
  await sensor.setValue(count);
});

// Publish local changes too, for example when the device counts an event.
async function increment() {
  count = Math.min(count + 1, counter.entity.max);
  await counter.setValue(count);
}
await increment();
```

- [Blinkstick example](./examples/blinkstick/index.mjs) using [my other library](https://github.com/Ginden/blinkstick-node-v2)

### Good practices

- Create a bridge class between your device and HA representation. This will get ugly really fast if you try to do everything in the callback. This is especially important for devices with multiple entities (e.g. a light with a color temperature and brightness).

## Contributing

Contributions and suggestions are welcome! Please open an issue or pull request on GitHub.

Quick overview of available commands:

- `npm run prepare` - build the project
- `npm run lint` - run ESLint
- `npm run lint:fix` - run ESLint and fix issues
- `npm run prettier` - run Prettier with `--write` flag
- `npm test` - run unit tests (no network access)
- `npm run test:integration` - run integration tests against a real MQTT broker

#### Integration tests

`npm run test:integration` runs `src/**/*.integration.spec.ts`. By default, each enabled test starts its own [aedes](https://github.com/moscajs/aedes) MQTT broker in-process, listening on an ephemeral `127.0.0.1` port, and connects the library and a client playing Home Assistant to it over TCP. No Docker, Mosquitto, Home Assistant, or other live infrastructure is required. These tests are excluded from `npm test` and `npm run verify`.

To also test MQTT 5 retained discovery expiry, run `MOSQUITTO_BIN=mosquitto npm run test:integration` with Mosquitto on your path. The test starts a temporary loopback broker and checks that only the expired configuration disappears.

#### Home Assistant smoke test

Run `npm run test:ha` separately with [uv](https://docs.astral.sh/uv/) and Python 3.14 available. The first run downloads Home Assistant Core and its MQTT dependencies into an isolated environment. The versions are pinned in the npm script because the test uses Home Assistant's Python bootstrap and configuration flow.

The test starts a temporary Home Assistant instance and an Aedes broker on ephemeral loopback ports. It checks retained discovery and state templates for a light, switch, and cover, then calls Home Assistant services and checks the MQTT commands, including cover lift and tilt. It needs no existing Home Assistant configuration, broker, or Docker daemon.

## License

Apache 2.0
