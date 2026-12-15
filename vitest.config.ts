import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: ['web/src/*.js'],
      exclude: ['web/src/three.js'],
      reporter: ['text', 'json-summary'],
      // Count every first-party module, including UI exercised separately in
      // Playwright. Protect geometry and marker logic with stricter floors.
      thresholds: {
        statements: 38,
        branches: 35,
        functions: 41,
        lines: 39,
        'web/src/{bestiary,item-guide}.js': {
          statements: 98,
          branches: 94,
          functions: 100,
          lines: 100,
        },
        'web/src/profiles.js': {
          statements: 92,
          branches: 88,
          functions: 100,
          lines: 94,
        },
        'web/src/changelog.js': {
          statements: 92,
          branches: 88,
          functions: 100,
          lines: 96,
        },
        'web/src/{containers,foundations,rooms,scene-index,sections,spectator,surface,viewport,walk}.js': {
          statements: 94,
          branches: 88,
          functions: 94,
          lines: 95,
        },
        'web/src/{comparison,interactions,live-loot,map-layers}.js': {
          statements: 89,
          branches: 91,
          functions: 92,
          lines: 89,
        },
      },
    },
    // Exercise the shipped modules directly. The history and Live tests use
    // Node's ESM hooks to substitute browser dependencies by exact URL.
    experimental: { viteModuleRunner: false, nodeLoader: false },
  },
});
