import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'dev-dist', 'node_modules']),
  {
    // Service worker: runs in a worker context with importScripts globals
    // that are not part of the browser environment.
    files: ['public/**/*.js'],
    languageOptions: {
      globals: {
        ...globals.serviceworker,
        firebase: 'readonly',
      },
    },
  },
  {
    // Previously only **/*.{ts,tsx} was linted, so the .jsx/.js majority of
    // the app was effectively unchecked.
    files: ['**/*.{js,jsx,ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      // The app is not yet type-checked; `any`-style implicit loose typing is
      // widespread and is not an error worth blocking on yet.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
      }],
      'no-unused-vars': ['warn', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
      }],
      // Many screens read localStorage/window state in a mount effect and copy
      // it into state. This is a real (if mild) extra render, and the ideal fix
      // is a lazy useState initialiser per component. Flagged, not blocked, so
      // CI stays useful while the refactor happens.
      'react-hooks/set-state-in-effect': 'warn',
      // WeatherWidget exports a helper alongside its component, which only
      // affects Fast Refresh granularity during development.
      'react-refresh/only-export-components': 'warn',
    },
  },
])
