# TODO

Unit tests cover discovery payloads, state publications, commands, reconnects, and transport failures. Run `npm run test:integration` for MQTT 3.1.1 broker tests. Testing against Home Assistant and checking MQTT 5 retained-message expiry remain open.

## MQTT entity coverage

The formerly missing entity types below are now implemented. As Home Assistant continues to evolve, [new MQTT integrations are added](https://www.home-assistant.io/integrations/?search=mqtt), so this list may be out of date.

- [x] [Device tracker](https://www.home-assistant.io/integrations/device_tracker.mqtt/)
- [x] [Event](https://www.home-assistant.io/integrations/event.mqtt/)
- [x] [Fan](https://www.home-assistant.io/integrations/fan.mqtt/)
- [x] [HVAC](https://www.home-assistant.io/integrations/climate.mqtt/)
- [x] [Humidifier](https://www.home-assistant.io/integrations/humidifier.mqtt/)
- [x] [Infrared](https://www.home-assistant.io/integrations/infrared.mqtt/)
- [x] [Lawn mower](https://www.home-assistant.io/integrations/lawn_mower.mqtt/)
- [x] [Lock](https://www.home-assistant.io/integrations/lock.mqtt/)
- [x] [Notify](https://www.home-assistant.io/integrations/notify.mqtt/)
- [x] [Alarm control panel](https://www.home-assistant.io/integrations/alarm_control_panel.mqtt/)
- [x] [Scene](https://www.home-assistant.io/integrations/scene.mqtt/)
- [x] [Siren](https://www.home-assistant.io/integrations/siren.mqtt/)
- [x] [Tag scanner](https://www.home-assistant.io/integrations/tag.mqtt/)
- [x] [Vacuum](https://www.home-assistant.io/integrations/vacuum.mqtt/)
- [x] [Valve](https://www.home-assistant.io/integrations/valve.mqtt/)
- [x] [Water heater](https://www.home-assistant.io/integrations/water_heater.mqtt/)
- [x] [Firmware update](https://www.home-assistant.io/integrations/update.mqtt/)

## Missing types

Some subscribers still infer `unknown` for `command.json` and `withCommand()`. Review payload types against what each entity actually parses. Plain text and raw commands have separate events.

## Save bandwidth

Currently, mostly long property names are used. This is easier to debug, but in bandwidth-constrained environments this is rather suboptimal. Some kind of translation table should be used to convert between the long and short names. This is not a priority for me, but if you want to help with this, please open an issue or pull request.

### Discovery batching

Combine multiple entity configuration payloads into a single message to save bandwidth and provide atomic updates.

This is a relatively new feature in Home Assistant, and I'm not sure if it's supported by any of the existing libraries.

## Other missing features

- General:
  - [ ] Automatically republish discovery when entity properties change. Callers can already use `writeConfig()` after updating metadata.
  - [x] Keep explicitly unregistered entities out of rediscovery and command routing until registered again.
  - [ ] Automatically remove stale entities without requiring `unregister()` or `unregisterAll()`.
  - [x] Republish discovery when Home Assistant sends `online` on the configured status topic.
  - [ ] Support MQTT last-will configuration for the caller-provided client.

### Controls and templates

- [x] Cover lift and tilt commands, feedback, and templates
- [x] Switch command and state templates (`command_template` and `value_template`)
- [x] Light on, off, and state templates with the template schema
