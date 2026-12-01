// ESLint flat config (ESLint 9+), same rules as the former .eslintrc.cjs.
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // The former `--ext ts,tsx` linted TypeScript files only.
  { ignores: ['dist/**', '**/*.{js,jsx,cjs,mjs}'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
    plugins: {
      'react-refresh': reactRefresh,
    },
    // Warnings don't fail `npm run lint`: only `any` is a warning, to type
    // gradually. Everything else is an error.
    rules: {
      'react-refresh/only-export-components': [
        'error',
        { allowConstantExport: true, extraHOCs: ['styled'] },
      ],
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-explicit-any': 'warn',
      // typescript-eslint 8 also reports unused `catch (error)` bindings;
      // v7 did not.
      '@typescript-eslint/no-unused-vars': ['error', { caughtErrors: 'none' }],
      // Rules new in the recommended sets of ESLint 10, typescript-eslint 8
      // and react-hooks 7 that report existing code. Kept off (or relaxed)
      // so that `npm run lint` means the same as before the upgrade; fix the
      // code and turn them on separately.
      '@typescript-eslint/no-unused-expressions': [
        'error',
        { allowShortCircuit: true, allowTernary: true },
      ],
      'no-useless-assignment': 'off',
      'react-hooks/immutability': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/set-state-in-render': 'off',
    },
  },
);
