import { defineConfig } from 'astro/config';
import blokd from '@fierst/blokd/astro';

export default defineConfig({ integrations: [blokd()], outDir: './astro-dist' });
