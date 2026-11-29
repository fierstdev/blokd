# `__APP_NAME__`

## Run the app

Run `npm install`, then `npm run dev`. Open the local URL printed in the terminal.
Edit `src/main.tsx` and save to see your changes. The counter in `src/counter.tsx`
shows how a generator component keeps local state between renders.
The welcome page's styles live in `src/styles.css`.

## Add a UI component

Run `npx blokd-ui add button` and install the dependencies printed by the CLI.
In `src/main.tsx`, import `Button` from `./ui/button` and render
`<Button variant="primary">Continue</Button>`. You own the files in `src/ui/`
and can edit them directly. The starter loads the theme stylesheet automatically.

## Build for production

Run `npm run check` to check formatting, lint, and types. Run `npm run build` to write the
production site to `dist/`, then `npm run preview` to try that build locally.

Explore the [interactive lessons](https://blokd.dev/learn) and
[Blokd guides](https://github.com/fierstdev/blokd/tree/main/docs/guides).
