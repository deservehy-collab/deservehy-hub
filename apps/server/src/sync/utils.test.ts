import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatBatchDate,
  hashUrl,
  normalizeUrl,
  parseTimestampMs,
  stripHtmlAndTruncate,
  truncateText,
} from './utils.ts';

describe('sync/utils', () => {
  it('normalizeUrl strips tracking params, hash, and trailing slash', () => {
    const cleaned = normalizeUrl(
      'https://example.com/news/story/?utm_source=rss&utm_medium=feed&ref=home&source=app&fbclid=abc123&keep=1#comments',
    );
    assert.equal(cleaned, 'https://example.com/news/story?keep=1');

    const root = normalizeUrl('https://example.com/');
    assert.equal(root, 'https://example.com/');
  });

  it('normalizeUrl rejects non-http protocols and invalid URLs', () => {
    assert.equal(normalizeUrl('javascript:alert(1)'), null);
    assert.equal(normalizeUrl('data:text/html,hi'), null);
    assert.equal(normalizeUrl('not-a-url'), null);
  });

  it('hashUrl produces deterministic SHA-256 hex digest', () => {
    const a = hashUrl('https://example.com/a');
    const b = hashUrl('https://example.com/a');
    const c = hashUrl('https://example.com/b');
    assert.equal(a.length, 64);
    assert.equal(a, b);
    assert.notEqual(a, c);
  });

  it('stripHtmlAndTruncate removes scripts/tags, decodes entities, and truncates to <=300', () => {
    const html =
      '<style>.x{color:red}</style><script>alert(1)</script><p>Hello &amp; <b>world</b>&nbsp;&lt;2026&gt; &#39;ok&#39;</p>';
    assert.equal(stripHtmlAndTruncate(html), "Hello & world <2026> 'ok'");

    const long = `<p>${'中'.repeat(350)}</p>`;
    const truncated = stripHtmlAndTruncate(long, 300);
    assert.ok(truncated !== null);
    assert.equal(truncated.length, 300);
  });

  it('truncateText handles empty inputs cleanly', () => {
    assert.equal(truncateText(''), null);
    assert.equal(truncateText('   \n\t  '), null);
    assert.equal(truncateText(null), null);
  });

  it('formatBatchDate computes Asia/Shanghai UTC+8 calendar day correctly', () => {
    // 2026-12-21T16:30:00Z == 2026-12-22T00:30:00+08:00
    const ms = Date.parse('2026-12-21T16:30:00.000Z');
    assert.equal(formatBatchDate(ms, 'Asia/Shanghai'), '2026-12-22');
    assert.equal(formatBatchDate(ms, 'UTC'), '2026-12-21');
  });

  it('parseTimestampMs handles seconds, milliseconds, ISO strings, and fallbacks', () => {
    const fallback = 1700000000000;
    assert.equal(parseTimestampMs(1700000100, fallback), 1700000100000);
    assert.equal(parseTimestampMs(1700000100123, fallback), 1700000100123);
    assert.equal(
      parseTimestampMs('2026-12-22T00:00:00Z', fallback),
      Date.parse('2026-12-22T00:00:00Z'),
    );
    assert.equal(parseTimestampMs('invalid-date', fallback), fallback);
    assert.equal(parseTimestampMs(null, fallback), fallback);
  });
});
