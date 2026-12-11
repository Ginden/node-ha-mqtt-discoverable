import { configDefaults, defineConfig } from 'vitest/config';

// Integration suite: starts an in-process MQTT broker (aedes) on an ephemeral localhost port.
export default defineConfig({
  test: {
    include: ['src/**/*.integration.spec.ts'],
    exclude: configDefaults.exclude,
  },
});
