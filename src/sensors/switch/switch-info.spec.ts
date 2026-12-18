import { expect, test } from 'vitest';
import { SwitchInfo } from './switch-info';
import { DeviceInfo } from '../../device-info';

test('serializes switch command and state templates under their Home Assistant keys', () => {
  const info = SwitchInfo.create({
    name: 'Relay',
    payloadOn: 'ON',
    payloadOff: 'OFF',
    commandTemplate: '{"power":"{{ value }}"}',
    valueTemplate: '{{ value_json.power }}',
  });

  expect(info.modelDump()).toEqual({
    component: 'switch',
    name: 'Relay',
    payload_on: 'ON',
    payload_off: 'OFF',
    command_template: '{"power":"{{ value }}"}',
    value_template: '{{ value_json.power }}',
  });
});

test('still requires a unique ID when a switch belongs to a device', () => {
  expect(() =>
    SwitchInfo.create({
      name: 'Relay',
      device: DeviceInfo.create({ name: 'Board', identifiers: ['board-1'] }),
    }),
  ).toThrow('unique_id');
});
