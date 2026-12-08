/**
 * Dependency versions written into generated projects by the web generators.
 * Latest stable at the time of the last catalog update; see docs/architecture/generator-contracts.md.
 *
 * Every entry is the output of `npm view <pkg> version` on 2026-12-07 and was proven
 * together in a scaffolded workspace (lint, typecheck, test, build, Storybook build).
 *
 * Notes on combinations:
 * - storybook 11 is outside the peer range `@nx/storybook@24.1.0` declares
 *   (`>=8.0.0 <11.0.0`; 24.1.1 declares the same). The Nx plugin only infers the
 *   `storybook dev` / `storybook build` targets from `.storybook/main.ts`, and both
 *   work on 11, so the catalog stays on the latest release. pnpm prints an unmet
 *   peer warning for it until Nx widens the range.
 * - `eslint-config-next` pulls `eslint-plugin-react`, `eslint-plugin-import` and
 *   `eslint-plugin-jsx-a11y`, whose peer ranges stop at ESLint 9 while the workspace
 *   is on ESLint 10. Linting the Next.js app passes; pnpm prints peer warnings.
 */
export const webVersions: Record<string, string> = {
  // React
  // Held at the React release the mobile catalog's Expo SDK pins, so a project
  // with web and mobile apps has one React. react-dom must match react exactly.
  react: '19.3.0',
  'react-dom': '19.3.0',
  '@types/react': '19.3.3',
  '@types/react-dom': '19.3.0',

  // Routing and server state
  'react-router': '8.5.3',
  '@tanstack/react-query': '5.108.6',

  // Styling
  tailwindcss: '4.3.5',
  '@tailwindcss/vite': '4.3.5',
  '@tailwindcss/postcss': '4.3.5',
  clsx: '2.1.1',
  'tailwind-merge': '3.7.3',

  // API client generation
  orval: '8.52.0',

  // Vite toolchain
  vite: '8.4.1',
  '@vitejs/plugin-react-swc': '4.3.3',
  '@vitejs/plugin-react': '6.3.1',
  'vite-plugin-dts': '5.1.2',

  // Tests
  vitest: '5.1.2',
  '@vitest/coverage-v8': '5.1.2',
  '@vitest/ui': '5.1.2',
  jsdom: '31.0.1',
  '@testing-library/react': '16.3.3',
  '@testing-library/dom': '10.4.2',

  // Storybook
  storybook: '11.0.2',
  '@storybook/react': '11.0.2',
  '@storybook/react-vite': '11.0.2',

  // Next.js
  next: '16.5.0',
  'eslint-config-next': '16.5.0',
  '@next/eslint-plugin-next': '16.5.0',

  // Browser error and log reporting to OpenObserve
  '@openobserve/browser-logs': '0.4.3',
};
