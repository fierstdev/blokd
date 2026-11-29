import { cpSync, mkdirSync } from 'node:fs';

const source = new URL('../', import.meta.resolve('@fierst/blokd/create'));
const target = new URL('./starter/', import.meta.url);
mkdirSync(new URL('bin/', target), { recursive: true });
cpSync(new URL('bin/create.mjs', source), new URL('bin/create.mjs', target));
cpSync(new URL('template/', source), new URL('template/', target), { recursive: true });
cpSync(new URL('../template/README.md', import.meta.url), new URL('template/README.md', target));
