/**
 * Sanitizes untrusted SVG markup against XSS before importing as an image or custom shape (PRD Phase 5 Security Gate).
 */
export function sanitizeSvgMarkup(rawSvg: string): string {
  let clean = rawSvg;

  // Strip dangerous executable/embedded tags completely (including inner content)
  const dangerousTags = ['script', 'iframe', 'object', 'embed', 'foreignObject', 'applet'];
  for (const tag of dangerousTags) {
    const blockRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    clean = clean.replace(blockRe, '').replace(selfRe, '');
  }

  // Strip inline event handler attributes (onload=, onclick=, onerror=, etc.)
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Neutralize javascript: and data:text/html URIs in href/xlink:href/src
  clean = clean.replace(
    /((?:xlink:)?href|src)\s*=\s*(?:"\s*(?:javascript:|data:text\/html)[^"]*"|'\s*(?:javascript:|data:text\/html)[^']*')/gi,
    '$1=""'
  );

  return clean.trim();
}

export interface ImportedSvgShape {
  sanitizedSvg: string;
  pathStrings: string[];
  width: number;
  height: number;
}

/**
 * Extracts normalized path `d` attributes from sanitized SVG markup for custom shape import.
 */
export function parseCustomSvgShape(rawSvg: string): ImportedSvgShape {
  const sanitizedSvg = sanitizeSvgMarkup(rawSvg);
  const pathStrings: string[] = [];
  const pathRe = /<path\b[^>]*\bd\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;
  let match: RegExpExecArray | null;
  while ((match = pathRe.exec(sanitizedSvg)) !== null) {
    const d = (match[1] ?? match[2] ?? '').trim();
    if (d) pathStrings.push(d);
  }

  let width = 120;
  let height = 80;
  const vbMatch = sanitizedSvg.match(/viewBox\s*=\s*["']([^"']+)["']/i);
  if (vbMatch) {
    const nums = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (nums.length === 4 && nums[2] > 0 && nums[3] > 0) {
      width = Math.min(320, Math.max(48, Math.round(nums[2])));
      height = Math.min(320, Math.max(48, Math.round(nums[3])));
    }
  }

  return { sanitizedSvg, pathStrings, width, height };
}

/**
 * Deterministic fast FNV-1a 64-bit-like hex hash for content-addressed asset paths.
 */
export function computeContentHash(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[i] + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}
