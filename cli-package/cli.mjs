#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { scaffoldProject } from './starter/bin/create.mjs';

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      force: { type: 'boolean' },
      install: { type: 'boolean', short: 'i' },
    },
  });
  if (values.help) {
    console.log(
      'Usage: blokd [directory] [-i | --install] [--force]\nCreates my-blokd-app by default. Use -i or --install to run npm install in the new app. Use --force to overwrite existing starter files.',
    );
  } else if (values.version) {
    console.log(JSON.parse(readFileSync(new URL('./package.json', import.meta.url))).version);
  } else {
    if (positionals.length > 1)
      throw new Error('Expected one project directory. Quote paths containing spaces.');
    const result = scaffoldProject(positionals[0], process.cwd(), { force: values.force });
    console.log('Created ' + result.pkgName + ' in ' + result.targetDir);
    if (values.install) {
      console.log('Installing project dependencies with npm…');
      const child = spawnSync(
        process.platform === 'win32' ? 'cmd.exe' : 'npm',
        process.platform === 'win32' ? ['/d', '/c', 'npm.cmd install'] : ['install'],
        { cwd: result.targetDir, stdio: 'inherit' },
      );
      if (child.status === 0) {
        console.log('From the project directory, run npm run dev.');
      } else {
        if (child.error) console.error(child.error.message);
        console.error(
          'Installation did not finish. Your project files are in ' +
            result.targetDir +
            '. Run npm install there to retry.',
        );
        process.exitCode = child.status ?? 1;
      }
    } else {
      console.log('From the project directory, run npm install and then npm run dev.');
    }
  }
} catch (error) {
  console.error('blokd: ' + error.message);
  process.exitCode = 1;
}
