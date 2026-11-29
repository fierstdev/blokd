// Blokd Astro Integration (`@fierst/blokd/astro`)
// Registers Blokd's server & client renderers and wires `@fierst/blokd/vite` into Astro's Vite pipeline.
//
// Usage in `astro.config.mjs`:
//   import { defineConfig } from 'astro/config';
//   import blokd from '@fierst/blokd/astro';
//
//   export default defineConfig({
//     integrations: [blokd()],
//   });

import blokdVite, { type BlokdPluginOptions, type FilterPattern } from '../vite.ts';

export interface BlokdAstroOptions {
  /** File extensions or glob/RegExp patterns to compile with Blokd (default: ['.tsx', '.jsx']) */
  include?: readonly FilterPattern[];
  /** Optional path patterns to exclude (e.g. when coexisting with @astrojs/react) */
  exclude?: readonly FilterPattern[];
  /** Override Blokd runtime import specifier (default: '@fierst/blokd') */
  runtimeImport?: string;
}

export interface AstroRendererConfig {
  name: string;
  clientEntrypoint: string;
  serverEntrypoint: string;
}

export interface AstroSetupContext {
  addRenderer(renderer: AstroRendererConfig): void;
  updateConfig(config: Record<string, any>): void;
}

export interface AstroIntegration {
  name: string;
  hooks: {
    'astro:config:setup'(ctx: AstroSetupContext): void;
  };
}

export function blokdAstro(options: BlokdAstroOptions = {}): AstroIntegration {
  const viteOpts: BlokdPluginOptions = {
    include: options.include,
    exclude: options.exclude,
    runtimeImport: options.runtimeImport,
  };

  return {
    name: 'blokd',
    hooks: {
      'astro:config:setup'({ addRenderer, updateConfig }) {
        addRenderer({
          name: 'blokd',
          clientEntrypoint: '@fierst/blokd/astro/client',
          serverEntrypoint: '@fierst/blokd/astro/server',
        });

        updateConfig({
          vite: {
            plugins: [blokdVite(viteOpts)],
            optimizeDeps: {
              exclude: [
                '@fierst/blokd',
                '@fierst/blokd/astro',
                '@fierst/blokd/astro/client',
                '@fierst/blokd/astro/server',
              ],
            },
          },
        });
      },
    },
  };
}

export default blokdAstro;
