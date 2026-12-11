import { configDefaults, defineConfig } from 'vitest/config';

// Default suite: pure unit tests, no sockets. Broker-backed tests run via `npm run test:integration`.
export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, '**/*.integration.spec.ts'],
  },
});
