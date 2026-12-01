import { createHash } from 'node:crypto';

/** Inline `<script>` blocks (no `src`): the page has one, which paints the saved theme before React loads. */
function inlineScripts(html: string): string[] {
  return [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]!);
}

/**
 * The Content-Security-Policy for everything the API serves. Scripts may come from this origin only, plus the
 * page's own inline scripts by hash (so an injected `<script>` or an `onclick` does not run, and a page change
 * needs no CSP edit: the hash is taken from the HTML being served). `wasm-unsafe-eval` lets the chess engine
 * compile its WebAssembly and nothing else: `eval` stays off. The engine's workers are same-origin files, which
 * 'self' covers (worker-src falls back to script-src).
 */
export function contentSecurityPolicy(indexHtml?: string): string {
  const hashes = (indexHtml ? inlineScripts(indexHtml) : []).map((code) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`);
  return [
    `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(' ')}`.trim(),
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ');
}
