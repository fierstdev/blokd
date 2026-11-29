import { defineConfig } from 'vite-plus';
import blokd from '@fierst/blokd/vite';

export default defineConfig({
  plugins: [blokd()],
  lint: {
    ignorePatterns: ['node_modules/**', 'dist/**'],
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  fmt: {
    singleQuote: true,
    semi: true,
  },
});
