// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { sanitizeHtml } from './sanitizeHtml';

describe('sanitizeHtml', () => {
  it.each([
    '<img src=x onerror=alert(1)>',
    '<img src=x/onerror=alert(1)>',
    '<img/onerror="alert(1)"src=x>',
    '<a href=javascript:alert(1)>x</a>',
    '<a href="java\tscript:alert(1)">x</a>',
    '<a href="vbscript:x">x</a>',
    '<iframe src="javascript:alert(1)">',
    '<iframe srcdoc="<script>alert(1)</script>">',
    '<svg><script>alert(1)</script></svg>',
    '<svg onload=alert(1)>',
    '<form action="javascript:alert(1)"><button>x</button></form>',
    '<object data="x.html"></object>',
    '<div style="x" onclick=alert(1)>x</div>',
  ])('takes the code out of %s', (html) => {
    expect(sanitizeHtml(html)).not.toMatch(
      /script:|<script|<iframe|<svg|<form|<object|srcdoc|\son\w+=|alert\(1\)["' >]*=/i,
    );
  });

  it('keeps ordinary markup, buttons and pictures', () => {
    for (const html of [
      'Just words, 2 > 1',
      '<p>A <strong>bold</strong> <em>move</em></p>',
      '<button type="button" class="delve-check-btn" data-check="will|dc:20">Will</button>',
      '<img src="icons/a.webp" alt="a">',
      '<img src="data:image/png;base64,AAAA">',
      '<a href="https://example.com/a?b=c:d">link</a>',
      '<a href="/local/page?x=a:b">link</a>',
    ]) {
      expect(sanitizeHtml(html)).toBe(html);
    }
  });
});
