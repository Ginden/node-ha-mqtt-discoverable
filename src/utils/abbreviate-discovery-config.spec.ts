import { expect, test } from 'vitest';
import { abbreviateDiscoveryConfig } from './abbreviate-discovery-config';

test('preserves both values when a custom config already uses the short key', () => {
  const config = { stat_t: 'first', state_topic: 'second', command_topic: 'set' };
  expect(abbreviateDiscoveryConfig(config)).toEqual({
    stat_t: 'first',
    state_topic: 'second',
    cmd_t: 'set',
  });
});

test('abbreviates default_entity_id to the key Home Assistant expands', () => {
  expect(abbreviateDiscoveryConfig({ default_entity_id: 'switch.pump' })).toEqual({
    def_ent_id: 'switch.pump',
  });
});
