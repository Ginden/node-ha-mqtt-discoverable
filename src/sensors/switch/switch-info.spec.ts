import { expect, test } from 'vitest';
import { SwitchInfo } from './switch-info';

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
