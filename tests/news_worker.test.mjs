import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_NEWS_REGIONS,
  decodeHtmlEntities,
  parseRssXml,
  sanitizeHttpUrl,
  mergeAndDedupeNews,
  handleNewsRequest,
} from '../cloudflare-worker/newsRoutes.js';

test('newsRoutes allows expected countries/categories and blocks unsafe URLs', () => {
  for (const r of ['all', 'india', 'us', 'europe', 'japan', 'china', 'australia', 'forex', 'crypto', 'macro']) {
    assert.equal(ALLOWED_NEWS_REGIONS.has(r), true);
  }
  assert.equal(sanitizeHttpUrl('https://economictimes.indiatimes.com/a'), 'https://economictimes.indiatimes.com/a');
  assert.equal(sanitizeHttpUrl('http://example.com/news'), 'http://example.com/news');
  assert.equal(sanitizeHttpUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeHttpUrl('data:text/html,<script>x</script>'), '');
  assert.equal(decodeHtmlEntities('Sensex &amp; Nifty &#39;rally&#39; &ldquo;higher&rdquo;'), "Sensex & Nifty 'rally' \"higher\"");
});

test('parseRssXml parses RSS 2.0 and Atom entries, strips tags, extracts publisher source, and blocks unsafe links', () => {
  const rss = `<?xml version="1.0"?><rss><channel>
    <item>
      <title><![CDATA[Nifty 50 hits record high - Mint]]></title>
      <link>https://www.livemint.com/markets/nifty-1</link>
      <description><![CDATA[<p>Banks &amp; IT lead <b>gains</b>.</p>]]></description>
      <pubDate>Fri, 26 Dec 2026 07:00:00 GMT</pubDate>
      <source url="https://www.livemint.com">Mint</source>
    </item>
    <item>
      <title>Evil link item</title>
      <link>javascript:alert(1)</link>
      <description>Ignored url</description>
    </item>
  </channel></rss>`;
  const parsed = parseRssXml(rss, { source: 'LiveMint', provider: 'livemint', region: 'india' });
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].title, 'Nifty 50 hits record high');
  assert.equal(parsed[0].source, 'Mint');
  assert.equal(parsed[0].description, 'Banks & IT lead gains.');
  assert.equal(parsed[0].url, 'https://www.livemint.com/markets/nifty-1');
  assert.equal(parsed[0].publishedAt, '2026-12-26T07:00:00.000Z');
  assert.equal(parsed[1].url, '');

  const gParsed = parseRssXml(rss, { source: 'Google News India', provider: 'gnews_in', region: 'india' });
  assert.equal(gParsed[0].description, '');

  const atom = `<feed><entry><title>BOJ holds rates</title><link href="https://example.jp/boj"/><summary>Yen steady</summary><updated>2026-12-26T06:00:00Z</updated></entry></feed>`;
  const atomParsed = parseRssXml(atom, { source: 'Japan Feed', provider: 'jp', region: 'japan' });
  assert.equal(atomParsed.length, 1);
  assert.equal(atomParsed[0].title, 'BOJ holds rates');
  assert.equal(atomParsed[0].url, 'https://example.jp/boj');
});

test('mergeAndDedupeNews deduplicates stories, keeps richer entry, and sorts newest first', () => {
  const { articles, sources } = mergeAndDedupeNews([
    {
      status: 'fulfilled',
      value: {
        id: 'et', name: 'Economic Times', ok: true, count: 2,
        articles: [
          { title: 'RBI keeps repo rate steady', description: '', source: 'Economic Times', url: '', publishedAt: '2026-12-26T05:00:00.000Z', region: 'india', provider: 'et' },
          { title: 'Older story', description: 'Old', source: 'Economic Times', url: 'https://et.example/old', publishedAt: '2026-12-25T10:00:00.000Z', region: 'india', provider: 'et' },
        ],
      },
    },
    {
      status: 'fulfilled',
      value: {
        id: 'livemint', name: 'LiveMint', ok: true, count: 1,
        articles: [
          { title: 'RBI keeps repo rate steady!', description: 'Full context from Mint', source: 'LiveMint', url: 'https://mint.example/rbi', publishedAt: '2026-12-26T06:00:00.000Z', region: 'india', provider: 'livemint' },
        ],
      },
    },
    { status: 'rejected', reason: new Error('HTTP 429') },
  ], 10);
  assert.equal(articles.length, 2);
  assert.equal(articles[0].title, 'RBI keeps repo rate steady!');
  assert.equal(articles[0].description, 'Full context from Mint');
  assert.equal(sources.length, 3);
  assert.equal(sources[2].ok, false);
});

test('handleNewsRequest enforces OPTIONS and GET only', async () => {
  const opt = await handleNewsRequest(new Request('https://x.test/api/news', { method: 'OPTIONS' }), new URL('https://x.test/api/news'), {});
  assert.equal(opt.status, 204);
  const post = await handleNewsRequest(new Request('https://x.test/api/news', { method: 'POST' }), new URL('https://x.test/api/news'), {});
  assert.equal(post.status, 405);
});
