import { expect, test } from 'vitest';
import { LightInfo } from './light-info';

const templates = {
  commandOnTemplate: '{"power":"ON"}',
  commandOffTemplate: '{"power":"OFF"}',
  stateTemplate: '{{ value_json.state }}',
};

test('serializes on, off, and state templates for the template light schema', () => {
  const info = LightInfo.create({
    name: 'Lamp',
    optimistic: false,
    stateSchema: 'template',
    brightness: true,
    ...templates,
  });

  expect(info.modelDump()).toEqual({
    component: 'light',
    name: 'Lamp',
    optimistic: false,
    schema: 'template',
    command_on_template: '{"power":"ON"}',
    command_off_template: '{"power":"OFF"}',
    state_template: '{{ value_json.state }}',
  });
});

test.each([
  [undefined, 'json'],
  ['basic', 'basic'],
])('omits template-schema keys when the light schema is %s', (stateSchema, discoverySchema) => {
  const info = LightInfo.create({ name: 'Lamp', optimistic: false, stateSchema, ...templates });

  expect(info.modelDump()).toEqual({
    component: 'light',
    name: 'Lamp',
    optimistic: false,
    schema: discoverySchema,
    payload_on: 'ON',
    payload_off: 'OFF',
  });
});
