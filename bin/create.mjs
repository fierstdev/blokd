#!/usr/bin/env node
// Blokd Project Scaffolder — Zero external dependencies.
// Usage:
//   vp dlx @fierst/blokd my-app
//   npx @fierst/blokd my-app
//   node bin/create.mjs my-app

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const BIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_DIR = path.resolve(BIN_DIR, '../template');
const BLOKD_VERSION = JSON.parse(
  fs.readFileSync(path.resolve(BIN_DIR, '../package.json'), 'utf-8'),
).version;

export function scaffoldProject(targetName, cwd = process.cwd(), options = {}) {
  const cleanName = (targetName || 'my-blokd-app').trim();
  const targetDir = path.resolve(cwd, cleanName);
  const pkgName =
    path
      .basename(targetDir)
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '-') || 'my-blokd-app';

  if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).length > 0 && !options.force) {
    throw new Error(
      `Target directory "${cleanName}" already exists and is not empty. Use --force to overwrite.`,
    );
  }

  fs.mkdirSync(targetDir, { recursive: true });
  const created = [];

  const copyDir = (srcDir, destDir) => {
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const from = path.join(srcDir, entry.name);
      const to = path.join(destDir, entry.name === 'gitignore' ? '.gitignore' : entry.name);
      if (entry.isDirectory()) {
        fs.mkdirSync(to, { recursive: true });
        copyDir(from, to);
      } else {
        const raw = fs.readFileSync(from, 'utf-8');
        const rendered = raw.replaceAll('__APP_NAME__', pkgName);
        fs.writeFileSync(to, rendered, 'utf-8');
        created.push(path.relative(targetDir, to).replace(/\\/g, '/'));
      }
    }
  };

  copyDir(TEMPLATE_DIR, targetDir);
  const pkgPath = path.join(targetDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    if (pkg.dependencies?.['@fierst/blokd']) {
      pkg.dependencies['@fierst/blokd'] = `^${BLOKD_VERSION}`;
      fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8');
    }
  }
  return { targetDir, pkgName, created };
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return (
      fs.realpathSync.native(process.argv[1]) ===
      fs.realpathSync.native(fileURLToPath(import.meta.url))
    );
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
})();

export function runCli(args = process.argv.slice(2)) {
  try {
    const { values, positionals } = parseArgs({
      args,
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
      return;
    }
    if (values.version) {
      console.log(BLOKD_VERSION);
      return;
    }
    if (positionals.length > 1) {
      throw new Error('Expected one project directory. Quote paths containing spaces.');
    }

    const name = positionals[0] || 'my-blokd-app';
    const res = scaffoldProject(name, process.cwd(), { force: Boolean(values.force) });
    console.log(`\nCreated Blokd app "${res.pkgName}" in ${res.targetDir}\n`);
    for (const f of res.created) console.log(`  + ${f}`);

    if (values.install) {
      console.log('\nInstalling project dependencies with npm...');
      const child = spawnSync(
        process.platform === 'win32' ? 'cmd.exe' : 'npm',
        process.platform === 'win32' ? ['/d', '/c', 'npm.cmd install'] : ['install'],
        { cwd: res.targetDir, stdio: 'inherit' },
      );
      if (child.status !== 0) {
        if (child.error) console.error(child.error.message);
        console.error(
          `Installation did not finish. Your project files are in ${res.targetDir}. Run npm install there to retry.`,
        );
        process.exit(child.status ?? 1);
      }
      console.log(`\nNext steps:\n  cd ${name}\n  npm run dev\n`);
      return;
    }

    console.log(`\nNext steps:\n  cd ${name}\n  vp install\n  vp dev\n`);
  } catch (err) {
    console.error(`[create-blokd] ${err.message}`);
    process.exit(1);
  }
}

if (isMain) runCli();
