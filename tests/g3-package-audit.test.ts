import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

describe('BLK-006 Package Exports, Browser Bundle Purity, Pack Hygiene & CLI', () => {
  it('resolves every declared package.json export ESM bundle and TypeScript declaration file', () => {
    for (const [subpath, target] of Object.entries(pkg.exports as Record<string, any>)) {
      if (typeof target === 'string') {
        expect(fs.existsSync(path.join(ROOT, target)), `Missing ${subpath} -> ${target}`).toBe(
          true,
        );
      } else {
        expect(
          fs.existsSync(path.join(ROOT, target.import)),
          `Missing ESM ${subpath} -> ${target.import}`,
        ).toBe(true);
        expect(
          fs.existsSync(path.join(ROOT, target.types)),
          `Missing DTS ${subpath} -> ${target.types}`,
        ).toBe(true);
      }
    }
    expect(pkg.engines?.node).toBe('>=20.19.0');
  });

  it('keeps browser entrypoints free of Node-only built-in imports', () => {
    const browserFiles = [
      'dist/index.mjs',
      'dist/jsx-runtime.mjs',
      'dist/router.mjs',
      'dist/revive.mjs',
      'dist/astro/client.mjs',
    ];
    for (const rel of browserFiles) {
      const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(code, `${rel} leaked node: import`).not.toMatch(/from\s+["']node:/);
    }
  });

  it('supports --help, --version, and clean directory scaffolding via bin/create.mjs', () => {
    const cli = path.join(ROOT, 'bin/create.mjs');
    const help = execFileSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
    expect(help).toContain('--install');
    expect(help).toContain('--force');

    const ver = execFileSync(process.execPath, [cli, '--version'], { encoding: 'utf8' }).trim();
    expect(ver).toBe(pkg.version);

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'blokd-cli-g3-'));
    try {
      const target = path.join(tmp, 'app one');
      execFileSync(process.execPath, [cli, target], { encoding: 'utf8' });
      expect(fs.existsSync(path.join(target, 'package.json'))).toBe(true);
      expect(fs.existsSync(path.join(target, 'src/main.tsx'))).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('ships only clean publishable artifacts in npm pack --dry-run (excluding tests and secrets)', () => {
    const pack = JSON.parse(
      process.platform === 'win32'
        ? execFileSync('cmd.exe', ['/d', '/s', '/c', 'npm pack --dry-run --json'], {
            cwd: ROOT,
            encoding: 'utf8',
          })
        : execFileSync('npm', ['pack', '--dry-run', '--json'], {
            cwd: ROOT,
            encoding: 'utf8',
          }),
    )[0];
    const paths = (pack.files as { path: string }[]).map((f) => f.path);
    expect(paths).toContain('LICENSE');
    expect(paths).toContain('README.md');
    expect(paths).toContain('llms.txt');
    expect(paths).toContain('dist/index.mjs');
    expect(paths.some((p) => p.startsWith('tests/'))).toBe(false);
    expect(paths.some((p) => p.endsWith('.env'))).toBe(false);
  });

  it('keeps llms.txt handbook in sync with docs/ guides and reference', () => {
    const llms = fs.readFileSync(path.join(ROOT, 'llms.txt'), 'utf8');
    expect(llms).toContain(`# Blokd ${pkg.version}`);
    expect(llms).toContain('CSSScopeRule');
    expect(llms).toContain('data-blokd-reload');
    expect(llms).toContain('blokd:revival-error');
  });
});
