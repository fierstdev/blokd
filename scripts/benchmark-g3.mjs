#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { _comp, _slot, _tpl } from '../dist/index.mjs';
import { renderToStream, renderToString } from '../dist/ssr.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

function measureBundleBytes() {
  const results = {};
  for (const name of fs.readdirSync(DIST, { recursive: true, encoding: 'utf8' })) {
    if (!name.endsWith('.mjs')) continue;
    const buf = fs.readFileSync(path.join(DIST, name));
    results[name.replace(/\\/g, '/')] = {
      rawBytes: buf.length,
      gzipBytes: gzipSync(buf).length,
    };
  }
  return results;
}

const tplRow = _tpl('<li><span><!--blokd:0--></span></li>', [{ kind: 'node', path: [0, 0, 0] }]);
function ListPage() {
  return Array.from({ length: 50 }, (_, i) => _slot(tplRow, [`Row ${i}`]));
}

function measureSyncSsr(iterations = 250) {
  // Warmup
  for (let i = 0; i < 20; i++) renderToString(_comp(ListPage, {}));
  const samples = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    const out = renderToString(_comp(ListPage, {}));
    const dt = performance.now() - t0;
    if (!out.includes('Row 49')) throw new Error('Invalid SSR output');
    samples.push(dt);
  }
  samples.sort((a, b) => a - b);
  return {
    iterations,
    medianMs: Number(samples[Math.floor(samples.length / 2)].toFixed(3)),
    p95Ms: Number(samples[Math.floor(samples.length * 0.95)].toFixed(3)),
  };
}

async function measureStreamingSsr(iterations = 40) {
  const dec = new TextDecoder();
  async function* AsyncCard() {
    yield '<span>loading</span>';
    await Promise.resolve();
    yield _comp(ListPage, {});
  }
  const samples = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    const reader = renderToStream(_comp(AsyncCard, {})).getReader();
    let html = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      html += dec.decode(value, { stream: true });
    }
    const dt = performance.now() - t0;
    if (!html.includes('Row 49')) throw new Error('Invalid streamed output');
    samples.push(dt);
  }
  samples.sort((a, b) => a - b);
  return {
    iterations,
    medianMs: Number(samples[Math.floor(samples.length / 2)].toFixed(3)),
    p95Ms: Number(samples[Math.floor(samples.length * 0.95)].toFixed(3)),
  };
}

const bundles = measureBundleBytes();
const syncSsr = measureSyncSsr();
const streamingSsr = await measureStreamingSsr();

const report = {
  package: '@fierst/blokd@1.3.0',
  nodeVersion: process.version,
  platform: process.platform,
  bundles,
  benchmarks: {
    syncSsr50Rows: syncSsr,
    streamingSsr50Rows: streamingSsr,
  },
  regressionBudgets: {
    maxRuntimeGzipBytes: 20_000,
    maxSyncSsr50RowsMedianMs: 5.0,
    maxStreamingSsr50RowsMedianMs: 10.0,
  },
};

console.log(JSON.stringify(report, null, 2));

const runtimeBundle =
  bundles[Object.keys(bundles).find((k) => k.startsWith('runtime-') && k.endsWith('.mjs'))];
if (!runtimeBundle || runtimeBundle.gzipBytes > report.regressionBudgets.maxRuntimeGzipBytes) {
  throw new Error('Runtime bundle gzip size exceeded budget');
}
if (syncSsr.medianMs > report.regressionBudgets.maxSyncSsr50RowsMedianMs) {
  throw new Error(`Sync SSR median ${syncSsr.medianMs}ms exceeded budget`);
}
if (streamingSsr.medianMs > report.regressionBudgets.maxStreamingSsr50RowsMedianMs) {
  throw new Error(`Streaming SSR median ${streamingSsr.medianMs}ms exceeded budget`);
}
