import { join } from 'node:path';

import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { importX } from 'eslint-plugin-import-x';
import tseslint from 'typescript-eslint';

const clientPackages = ['shared', 'api-client', 'design-tokens', 'i18n'];
const hexColour = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![\w-])/;
const allowedImports = {
  'apps/admin': clientPackages,
  'apps/api': ['shared', 'payments', 'design-tokens'],
  'apps/mobile': clientPackages,
  'apps/web': clientPackages,
  'packages/api-client': ['shared'],
  'packages/design-tokens': [],
  'packages/i18n': [],
  'packages/payments': ['shared'],
  'packages/shared': [],
};

const boundaries = Object.entries(allowedImports).map(([directory, allowed]) => {
  const forbidden = Object.keys(allowedImports).filter(
    (workspace) =>
      workspace !== directory && !allowed.some((name) => workspace === `packages/${name}`),
  );
  const names = forbidden.map((workspace) =>
    workspace.replace(/^packages\//, '@jeeker/').replace(/^apps\//, ''),
  );
  const portable = clientPackages.some((name) => directory === `packages/${name}`);
  const patterns = names.flatMap((name) => [name, `${name}/**`]);

  if (portable) {
    patterns.push(
      'expo',
      'expo/**',
      'expo-*',
      '@expo/**',
      'next',
      'next/**',
      'react-dom',
      'react-dom/**',
      'react-native',
      'react-native/**',
      'react-native-*',
    );
  }

  return {
    files: [`${directory}/**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}`],
    rules: {
      ...(portable ? { 'import-x/no-nodejs-modules': 'error' } : {}),
      // Check names even when pnpm has not linked the forbidden dependency.
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { patterns: [{ group: patterns, message: 'See the import rules in docs/repo-map.md.' }] },
      ],
      // Resolve file-based imports and TypeScript aliases against the same matrix.
      'import-x/no-restricted-paths': [
        'error',
        {
          basePath: import.meta.dirname,
          zones: [
            {
              target: directory,
              from: directory === 'apps/api'
                ? forbidden.filter((workspace) => workspace !== 'packages/i18n')
                : [...forbidden, 'database'],
            },
            // The API reads localized copy from the bundled catalog.
            ...(directory === 'apps/api' ? [{
              target: directory,
              from: 'packages/i18n',
              except: ['./src/en.json'],
            }] : []),
          ],
        },
      ],
    },
  };
});

export default tseslint.config(
  {
    ignores: [
      '**/.expo/**',
      '**/.next/**',
      '**/build/**',
      '**/coverage/**',
      '**/dist/**',
      'apps/api/api/index.js',
      '**/*-env.d.ts',
    ],
  },
  ...tseslint.configs.recommended,
  {
    plugins: { 'import-x': importX },
    settings: {
      'import-x/resolver-next': [
        createTypeScriptImportResolver({
          noWarnOnMultipleProjects: true,
          project: ['apps/*/tsconfig.json', 'packages/*/tsconfig.json'].map((pattern) =>
            join(import.meta.dirname, pattern),
          ),
        }),
      ],
    },
  },
  ...boundaries,
  {
    files: ['apps/*/{src,app}/**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: `:matches(Literal[value=${hexColour}], TemplateElement[value.cooked=${hexColour}])`,
          message: 'Use a semantic colour from @jeeker/design-tokens.',
        },
      ],
    },
  },
);
