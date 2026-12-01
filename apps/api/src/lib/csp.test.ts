import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy } from './csp';

const hash = (code: string) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`;

describe('contentSecurityPolicy', () => {
  it('allows own scripts and wasm, hashes the inline script, and never allows eval or inline in general', () => {
    const inline = "\n  (function(){ document.documentElement.dataset.theme = 'dark'; })();\n";
    const html = `<head><script>${inline}</script></head><body><script type="module" crossorigin src="/assets/index-abc.js"></script></body>`;
    const csp = contentSecurityPolicy(html);
    expect(csp).toContain(`script-src 'self' 'wasm-unsafe-eval' ${hash(inline)};`);
    expect(csp).not.toMatch(/'unsafe-inline'|'unsafe-eval'/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    // Only the one inline script is hashed: the module script has a src.
    expect(csp.match(/sha256-/g)).toHaveLength(1);
  });

  it('works without a page (API only)', () => {
    expect(contentSecurityPolicy()).toMatch(/^script-src 'self' 'wasm-unsafe-eval'; frame-ancestors/);
  });
});
