import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import pluginVue from 'eslint-plugin-vue';
import prettierConfig from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/node_modules/**',
      'apps/desktop/src-tauri/**',
      'apps/client/public/systems/**',
      'docs/foundry-reference/**',
      '.cache/**',
      '**/.wrangler/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
      },
    },
    rules: {
      // TypeScript / vue-tsc already checks DOM & TS globals strictly
      'no-undef': 'off',
    },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
    },
  },
  {
    // Architectural invariant (AGENTS.md): core packages & client shell NEVER import @delve/system-pf2e directly.
    files: [
      'packages/shared/**/*.{ts,mts,tsx}',
      'packages/engine/**/*.{ts,mts,tsx}',
      'packages/networking/**/*.{ts,mts,tsx}',
      'packages/sdk/**/*.{ts,mts,tsx}',
      'apps/client/**/*.{ts,mts,tsx,vue}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@delve/system-pf2e', '@delve/system-pf2e/*', '**/system-pf2e/**'],
              message:
                'Core packages and apps/client must stay game-system agnostic. Register PF2e strictly via @delve/sdk.',
            },
          ],
        },
      ],
    },
  },
  prettierConfig,
);
