#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { scaffoldProject } from './starter/bin/create.mjs';

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      force: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(
      'Usage: blokd [directory] [--force]\nCreates my-blokd-app by default. Use --force to overwrite existing starter files.',
    );
  } else if (values.version) {
    console.log(JSON.parse(readFileSync(new URL('./package.json', import.meta.url))).version);
  } else {
    if (positionals.length > 1)
      throw new Error('Expected one project directory. Quote paths containing spaces.');
    const result = scaffoldProject(positionals[0], process.cwd(), { force: values.force });
    console.log('Created ' + result.pkgName + ' in ' + result.targetDir);
    console.log('From the project directory, run npm install and then npm run dev.');
  }
} catch (error) {
  console.error('blokd: ' + error.message);
  process.exitCode = 1;
}
