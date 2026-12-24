// @vitest-environment jsdom
// DOMPurify relies on a standards-compliant DOM tree walker.
import { describe, it, expect, vi } from 'vitest';
vi.unmock('dompurify');
import { sanitizeGridArea } from '@/components/ui/ResponsiveGrid';
import { sanitizeHtml, sanitizeText } from '@/lib/sanitizer';

describe('rendered content', () => {
  it('retains approved formatting without event handlers or embedded active content', () => {
    const output = sanitizeHtml(
      '<p class="foo">Hello <strong>there</strong><img src="image" onerror="example"><script>script content</script></p>'
    );
    expect(output).toBe('<p>Hello <strong>there</strong></p>');
  });
  it('preserves literal apostrophes and Unicode in plain text', () => {
    expect(sanitizeText("<em>Élodie O'Brien</em>")).toBe("Élodie O'Brien");
  });
  it.each(['header', 'main-content', 'widget_1'])(
    'preserves safe grid name %s',
    (value) => {
      expect(sanitizeGridArea(value)).toBe(value);
    }
  );
  it.each(['header<script>', 'main;color:red', 'header; background: red'])(
    'strips grid delimiters from %s',
    (value) => {
      expect(sanitizeGridArea(value)).toMatch(/^[a-zA-Z0-9_-]+$/);
    }
  );
});
