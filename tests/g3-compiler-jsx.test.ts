import { SourceMap } from 'node:module';
import { describe, expect, it } from 'vite-plus/test';
import { compileModule } from '../src/compiler-oxc.ts';
import { html } from '../src/index.ts';
import { renderToString } from '../src/ssr.ts';

describe('BLK-002 JSX/TSX Oxc Compiler & Escape Correctness', () => {
  it('handles fragments, ternaries, mapped lists, spreads, directives, SVG namespaces, and TSX generics', () => {
    const source = `
      import { useContext as readCtx } from '@fierst/blokd';
      export function GenericList<T extends { id: string }>(props: {
        items: T[];
        flag: boolean;
        extra: Record<string, unknown>;
      }) {
        const v = readCtx({} as any);
        return (
          <>
            <svg viewBox="0 0 16 16" aria-hidden={props.flag}>
              <path d="M0 0h16v16H0z" />
            </svg>
            <div
              class="base"
              {...props.extra}
              data-after="explicit"
              disabled={false}
              title={null as unknown as string}
              class:active={props.flag}
              style:color="red"
              var:gap="8px"
            >
              {props.flag ? props.items.map((x) => <span key={x.id}>{x.id}</span>) : <em>empty</em>}
              {String(v ?? '')}
            </div>
          </>
        );
      }
    `;

    const out = compileModule(source, { sourceFile: 'C:\\repo\\src\\GenericList.tsx' });
    expect(out.code).toContain('_tpl(');
    expect(out.code).toContain('viewBox=\\"0 0 16 16\\"');
    expect(out.code).toContain('class:active');
    expect(out.code).toContain('style:color');
    expect(out.code).toContain('var:gap');
    expect(out.code).toContain('data-after');
    expect(out.exportedStateless).toContain('GenericList');
  });

  it('escapes untrusted text, attributes, and script contexts cleanly in SSR and html templates', () => {
    const xss = '<script>alert("xss")</script>&"';
    const rendered = renderToString(html`<div title="${xss}">${xss}</div>`);
    expect(rendered).not.toContain('<script>alert');
    expect(rendered).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&amp;&quot;');
  });

  it('generates valid V3 source maps resolving compiled identifiers back to TSX lines', () => {
    const tsx = [
      'export function Card(props: { label: string }) {',
      '  const sideEffect = globalThis ? props.label : "";',
      '  return <article data-side={sideEffect}>{props.label}</article>;',
      '}',
    ].join('\n');

    const res = compileModule(tsx, {
      sourceFile: 'C:\\dev\\blokd\\src\\Card.tsx',
      moduleUrl: '/src/Card.tsx',
    });

    const sm = new SourceMap(res.map as any);
    const lines = res.code.split('\n');
    const exprLine = lines.findIndex((l) => l.includes('sideEffect'));
    expect(exprLine).toBeGreaterThan(-1);
    const entry = sm.findEntry(exprLine, lines[exprLine].indexOf('sideEffect'));
    expect('originalLine' in entry ? entry.originalLine : -1).toBeGreaterThanOrEqual(1);
    expect(res.code).toContain('globalThis ? props.label : ""');
  });

  it('throws actionable SyntaxError codeframes on malformed JSX input', () => {
    expect(() =>
      compileModule('export function Broken() { return <div><span></div>; }', {
        sourceFile: 'src/Broken.tsx',
      }),
    ).toThrow(SyntaxError);
  });
});
