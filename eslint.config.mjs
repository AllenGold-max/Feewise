import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

const FRAMEWORK_IMPORTS = ['@nestjs/*', '@prisma/*', 'bullmq', 'ioredis', 'react', 'react-*'];
const IO_IMPORTS = [
  'node:*',
  'fs',
  'fs/*',
  'path',
  'os',
  'http',
  'https',
  'net',
  'crypto',
  'child_process',
  'worker_threads',
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/dist-worker/**',
      '**/coverage/**',
      'apps/api/prisma/migrations/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['apps/api/**/*.ts', 'packages/fixtures/**/*.ts', '*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ['packages/shared/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: FRAMEWORK_IMPORTS, message: 'packages/shared must stay framework-free.' },
          ],
        },
      ],
    },
  },
  // The engine is pure: no frameworks, no I/O, no clock, no randomness. Callers pass dates in.
  {
    files: ['packages/matching/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [...FRAMEWORK_IMPORTS, ...IO_IMPORTS],
              message: 'packages/matching must stay pure (no frameworks or I/O).',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'The engine must be deterministic.' },
        { object: 'Date', property: 'now', message: 'Pass dates in; the engine has no clock.' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Pass dates in; the engine has no clock.',
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'process', message: 'The engine must not read the environment.' },
        { name: 'fetch', message: 'The engine must not do I/O.' },
        { name: 'console', message: 'The engine returns reasons; it does not log.' },
      ],
    },
  },
);
