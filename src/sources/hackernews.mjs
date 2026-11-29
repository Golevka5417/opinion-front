const HN_BASE = 'https://hacker-news.firebaseio.com/v0';

function stripHtml(html) {
  return String(html || '')
    .replace(/<p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJson(url, timeoutMs = 12000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'OpinionFront/2.0 (+https://gavinmind.com/front/)' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function mapPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      try {
        results[i] = await fn(items[i], i);
      } catch {
        results[i] = null;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results.filter(Boolean);
}

export async function fetchHackerNewsSignals({ limit = 20, fetchComments = true } = {}) {
  const [topIds, bestIds] = await Promise.all([
    fetchJson(`${HN_BASE}/topstories.json`).catch(() => []),
    fetchJson(`${HN_BASE}/beststories.json`).catch(() => []),
  ]);

  const seen = new Set();
  const candidateIds = [];
  for (const id of [...topIds.slice(0, 40), ...bestIds.slice(0, 25)]) {
    if (!seen.has(id)) {
      seen.add(id);
      candidateIds.push(id);
    }
  }

  const stories = await mapPool(candidateIds.slice(0, 50), 10, async (id) => {
    const item = await fetchJson(`${HN_BASE}/item/${id}.json`, 8000);
    if (!item || item.type !== 'story' || item.dead || item.deleted || !item.title) return null;
    const score = Number(item.score || 0);
    const descendants = Number(item.descendants || 0);
    if (descendants < 25 && score < 80) return null;

    // Controversy heuristic: high comment-to-score ratio + strong comment volume
    const ratio = descendants / Math.max(1, score);
    const ratioScore = Math.min(100, (ratio / 1.4) * 100);
    const volWeight = Math.min(1, Math.log10(1 + descendants) / 2.6);
    const controversy_hint = Math.max(10, Math.min(98, Math.round(ratioScore * volWeight)));

    return {
      id: item.id,
      title: String(item.title).trim(),
      summary: stripHtml(item.text || '').slice(0, 400),
      url: item.url || `https://news.ycombinator.com/item?id=${item.id}`,
      hn_url: `https://news.ycombinator.com/item?id=${item.id}`,
      author: String(item.by || 'hn_user'),
      score,
      descendants,
      controversy_hint,
      heat_raw: score + descendants * 2,
      kids: Array.isArray(item.kids) ? item.kids.slice(0, 8) : [],
      published_at: item.time ? new Date(item.time * 1000).toISOString().replace('T', ' ').slice(0, 19) : '',
    };
  });

  // Sort by controversy * log(heat) to prioritize controversial hot discussions
  stories.sort((a, b) => (b.controversy_hint + Math.log10(1 + b.heat_raw) * 12) - (a.controversy_hint + Math.log10(1 + a.heat_raw) * 12));
  const picked = stories.slice(0, limit);

  // Fetch top comments for top 10 stories
  if (fetchComments) {
    await mapPool(picked.slice(0, 10), 5, async (st) => {
      const comments = await mapPool(st.kids.slice(0, 6), 6, async (cid) => {
        const c = await fetchJson(`${HN_BASE}/item/${cid}.json`, 6000);
        if (!c || c.dead || c.deleted || !c.text) return null;
        const text = stripHtml(c.text).slice(0, 320);
        if (text.length < 25) return null;
        return { author: c.by || 'hn', text, likes: 0 };
      });
      st.comments_sample = comments;
    });
  }

  return picked.map((st) => ({
    sig_id: `hn:${st.id}`,
    platform: 'hn',
    source_name: 'Hacker News',
    lang: 'en',
    title: st.title,
    summary: st.summary || `HN 热议：${st.score} 分 / ${st.descendants} 条评论 (${st.hn_url})`,
    url: st.hn_url,
    ext_url: st.url,
    author: st.author,
    heat_raw: st.heat_raw,
    comments_count: st.descendants,
    controversy_hint: st.controversy_hint,
    comments_sample: st.comments_sample || [],
    published_at: st.published_at,
  }));
}
