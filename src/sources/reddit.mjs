import * as cheerio from 'cheerio';

const DEFAULT_SUBREDDITS = [
  'technology',
  'artificial',
  'worldnews',
  'Economics',
  'business',
  'changemyview',
];

const UA = 'Mozilla/5.0 (compatible; OpinionFrontBot/2.0; +https://gavinmind.com/front/)';

async function fetchRedditJson(url, timeoutMs = 10000) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function fetchSubredditRss(sub) {
  const res = await fetch(`https://www.reddit.com/r/${sub}/hot/.rss?limit=10`, {
    headers: { 'User-Agent': UA, Accept: 'application/atom+xml, application/xml, text/xml' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  const $ = cheerio.load(xml, { xmlMode: true });
  const out = [];
  $('entry').slice(0, 8).each((idx, el) => {
    const node = $(el);
    const title = node.find('title').first().text().trim();
    const link = node.find('link[href]').first().attr('href') || '';
    const id = node.find('id').first().text().trim() || link;
    const author = node.find('author > name').first().text().replace(/^\/u\//, '').trim() || 'redditor';
    const content = node.find('content').first().text().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 320);
    if (!title) return;
    out.push({
      sig_id: `reddit:${id.slice(-16)}`,
      platform: 'reddit',
      source_name: `r/${sub}`,
      lang: 'en',
      title,
      summary: content,
      url: link,
      ext_url: '',
      author,
      heat_raw: Math.max(50, (12 - idx) * 40),
      comments_count: 30,
      controversy_hint: sub === 'changemyview' ? 82 : Math.max(45, 72 - idx * 3),
      comments_sample: [],
      published_at: '',
      _permalink: '',
    });
  });
  return out;
}

export async function fetchRedditSignals({ subreddits = DEFAULT_SUBREDDITS, limit = 24, fetchComments = true } = {}) {
  const results = await Promise.allSettled(
    subreddits.map(async (sub) => {
      try {
        const data = await fetchRedditJson(`https://www.reddit.com/r/${sub}/hot.json?limit=12&raw_json=1`);
        const children = data?.data?.children || [];
        if (children.length > 0) {
          return children
            .map((c) => c?.data)
            .filter((p) => p && !p.stickied && !p.over_18 && p.title)
            .map((p) => {
              const score = Math.max(0, Number(p.score || 0));
              const comments = Math.max(0, Number(p.num_comments || 0));
              const upvoteRatio = Number(p.upvote_ratio ?? 0.9);
              const splitScore = Math.min(100, Math.max(0, (1 - upvoteRatio) * 240));
              const ratioScore = Math.min(100, (comments / Math.max(10, score) / 0.6) * 100);
              const volWeight = Math.min(1, Math.log10(1 + comments) / 2.5);
              const controversy_hint = Math.max(
                12,
                Math.min(98, Math.round((0.55 * splitScore + 0.45 * ratioScore) * volWeight))
              );
              return {
                sig_id: `reddit:${p.id}`,
                platform: 'reddit',
                source_name: `r/${sub}`,
                lang: 'en',
                title: String(p.title).trim(),
                summary: String(p.selftext || '').replace(/\s+/g, ' ').trim().slice(0, 420),
                url: `https://www.reddit.com${p.permalink}`,
                ext_url: p.url || '',
                author: p.author || 'redditor',
                heat_raw: score + comments * 3,
                comments_count: comments,
                controversy_hint,
                comments_sample: [],
                published_at: p.created_utc
                  ? new Date(p.created_utc * 1000).toISOString().replace('T', ' ').slice(0, 19)
                  : '',
                _permalink: p.permalink,
              };
            });
        }
      } catch { /* fallback to RSS */ }
      return await fetchSubredditRss(sub);
    })
  );

  const all = [];
  for (const r of results) {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) {
      all.push(...r.value);
    }
  }

  // Deduplicate & filter meaningful discussion
  const filtered = all.filter((x) => x.comments_count >= 20 || x.heat_raw >= 150);
  filtered.sort(
    (a, b) =>
      (b.controversy_hint + Math.log10(1 + b.heat_raw) * 10) -
      (a.controversy_hint + Math.log10(1 + a.heat_raw) * 10)
  );
  const picked = filtered.slice(0, limit);

  // Optionally fetch top comments for top 6 controversial posts (when permalink exists)
  if (fetchComments && picked.length > 0) {
    await Promise.allSettled(
      picked.filter((x) => x._permalink).slice(0, 6).map(async (item) => {
        const j = await fetchRedditJson(
          `https://www.reddit.com${item._permalink}.json?limit=8&sort=top&raw_json=1`,
          9000
        );
        const list = j?.[1]?.data?.children || [];
        item.comments_sample = list
          .map((c) => c?.data)
          .filter((c) => c && c.body && c.author !== 'AutoModerator' && c.body !== '[deleted]' && c.body !== '[removed]')
          .slice(0, 6)
          .map((c) => ({
            author: c.author || 'redditor',
            text: String(c.body).replace(/\s+/g, ' ').trim().slice(0, 300),
            likes: Number(c.score || 0),
          }));
      })
    );
  }

  return picked.map(({ _permalink, ...rest }) => rest);
}
