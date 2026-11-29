import * as cheerio from 'cheerio';
import crypto from 'node:crypto';

export const DEFAULT_RSS_FEEDS = [
  {
    name: 'Google News · 国际头条',
    url: 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en',
    lang: 'en',
    platform: 'news',
  },
  {
    name: 'Google News · 科技',
    url: 'https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-US&gl=US&ceid=US:en',
    lang: 'en',
    platform: 'news',
  },
  {
    name: 'Google News · 中文热点',
    url: 'https://news.google.com/rss?hl=zh-CN&gl=CN&ceid=CN:zh-Hans',
    lang: 'zh',
    platform: 'news',
  },
  {
    name: 'BBC World',
    url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    lang: 'en',
    platform: 'news',
  },
  {
    name: 'TechCrunch',
    url: 'https://techcrunch.com/feed/',
    lang: 'en',
    platform: 'news',
  },
  {
    name: 'The Verge',
    url: 'https://www.theverge.com/rss/index.xml',
    lang: 'en',
    platform: 'news',
  },
  {
    name: '36氪',
    url: 'https://36kr.com/feed',
    lang: 'zh',
    platform: 'news',
  },
];

function stripHtml(html) {
  return String(html || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function hashId(str) {
  return crypto.createHash('sha1').update(String(str)).digest('hex').slice(0, 14);
}

async function fetchFeed(feed, perFeedLimit = 10) {
  const res = await fetch(feed.url, {
    headers: {
      'User-Agent': 'OpinionFront/2.0 (+https://gavinmind.com/front/)',
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  const $ = cheerio.load(xml, { xmlMode: true });

  const entries = [];
  const rssItems = $('item');
  if (rssItems.length > 0) {
    rssItems.slice(0, perFeedLimit).each((idx, el) => {
      const node = $(el);
      const title = stripHtml(node.find('title').first().text());
      const link = node.find('link').first().text().trim();
      const desc = stripHtml(node.find('description').first().text()).slice(0, 360);
      const pub = node.find('pubDate').first().text().trim();
      const sourceTag = stripHtml(node.find('source').first().text());
      if (!title) return;
      let published_at = '';
      if (pub) {
        const d = new Date(pub);
        if (!Number.isNaN(d.getTime())) {
          published_at = d.toISOString().replace('T', ' ').slice(0, 19);
        }
      }
      entries.push({
        sig_id: `news:${hashId(link || title)}`,
        platform: feed.platform || 'news',
        source_name: sourceTag ? `${feed.name} (${sourceTag})` : feed.name,
        lang: feed.lang || (/[\u4e00-\u9fa5]/.test(title) ? 'zh' : 'en'),
        title,
        summary: desc,
        url: link,
        author: sourceTag || feed.name,
        heat_raw: Math.max(10, 100 - idx * 8),
        comments_count: 0,
        controversy_hint: 50,
        comments_sample: [],
        published_at,
      });
    });
  } else {
    // Atom feed
    $('entry').slice(0, perFeedLimit).each((idx, el) => {
      const node = $(el);
      const title = stripHtml(node.find('title').first().text());
      const link = node.find('link[href]').first().attr('href') || '';
      const desc = stripHtml(
        node.find('summary').first().text() || node.find('content').first().text()
      ).slice(0, 360);
      const pub = node.find('published').first().text() || node.find('updated').first().text();
      if (!title) return;
      let published_at = '';
      if (pub) {
        const d = new Date(pub);
        if (!Number.isNaN(d.getTime())) {
          published_at = d.toISOString().replace('T', ' ').slice(0, 19);
        }
      }
      entries.push({
        sig_id: `news:${hashId(link || title)}`,
        platform: feed.platform || 'news',
        source_name: feed.name,
        lang: feed.lang || (/[\u4e00-\u9fa5]/.test(title) ? 'zh' : 'en'),
        title,
        summary: desc,
        url: link,
        author: feed.name,
        heat_raw: Math.max(10, 100 - idx * 8),
        comments_count: 0,
        controversy_hint: 50,
        comments_sample: [],
        published_at,
      });
    });
  }
  return entries;
}

export async function fetchNewsRssSignals({ customFeeds = [], perFeedLimit = 8 } = {}) {
  const feeds = [
    ...DEFAULT_RSS_FEEDS,
    ...customFeeds
      .filter((f) => f && f.url)
      .map((f) => ({
        name: f.name || new URL(f.url).hostname,
        url: f.url,
        lang: f.lang || '',
        platform: 'rss',
      })),
  ];

  const settled = await Promise.allSettled(feeds.map((f) => fetchFeed(f, perFeedLimit)));
  const out = [];
  const seenTitles = new Set();
  for (const r of settled) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value) {
      const key = item.title.toLowerCase().slice(0, 60);
      if (seenTitles.has(key)) continue;
      seenTitles.add(key);
      out.push(item);
    }
  }
  return out;
}
