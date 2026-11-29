# Blokd CLI

```sh
npx blokd my-app --install
cd my-app
npm run dev
```

The launcher uses the starter bundled with its pinned version of `@fierst/blokd`. The optional `--install` flag (short form `-i`) runs `npm install` inside the new app. Omit it to scaffold only. If installation fails, run `npm install` in the generated directory to retry. Run `npx blokd --help` for options.
