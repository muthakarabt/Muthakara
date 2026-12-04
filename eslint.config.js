// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const globals = require('globals');

module.exports = defineConfig([
  expoConfig,
  {
    // dist: web build output; public/ocr: copied third-party OCR engine
    ignores: ['dist/*', 'public/ocr/*'],
  },
  {
    files: ['scripts/**/*.js'],
    languageOptions: { globals: globals.node },
  },
  {
    // AI and speech keys live only on the server (netlify/functions). The app may use the
    // shared types, never code that calls an AI service directly.
    files: ['src/**/*.{ts,tsx}'],
    // src/lib/claude.ts is the server's Claude client (used by netlify/functions/ai.mts).
    ignores: ['src/**/*.test.ts', 'src/lib/claude.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/lib/claude',
              allowTypeImports: true,
              message: 'Server only: call the site function (cloud-ai.ts / claude-helper.ts) instead.',
            },
            {
              name: '@anthropic-ai/sdk',
              message: 'Server only: the key must never reach the app.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "Literal[value=/^(x-api-key|x-goog-api-key|Ocp-Apim-Subscription-Key|anthropic-dangerous-direct-browser-access)$/i]",
          message: 'AI and speech keys stay on the server: call a site function instead.',
        },
      ],
    },
  },
]);
