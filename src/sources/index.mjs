import { fetchHackerNewsSignals } from './hackernews.mjs';
import { fetchRedditSignals } from './reddit.mjs';
import { fetchNewsRssSignals, DEFAULT_RSS_FEEDS } from './news_rss.mjs';
import { fetchCnHotSignals } from './cn_hot.mjs';

export { DEFAULT_RSS_FEEDS };

export const SOURCE_GROUPS = {
  cn_hot: '中文全网热榜（知乎/微博/B站/虎扑/豆瓣）',
  hn: 'Hacker News 科技社区',
  reddit: 'Reddit 全球高讨论版块',
  news_rss: '全球主流新闻 & 自定义 RSS',
  x: 'X 平台高争议观点（复用本地已抓/同步数据）',
};

function normalizeWithinPlatform(signals) {
  const byPlatform = new Map();
  for (const s of signals) {
    if (!byPlatform.has(s.platform)) byPlatform.set(s.platform, []);
    byPlatform.get(s.platform).push(s);
  }
  for (const arr of byPlatform.values()) {
    const vals = arr.map((x) => Math.log10(1 + Math.max(0, Number(x.heat_raw || 0))));
    const mx = Math.max(1, ...vals);
    const mn = Math.min(...vals);
    const span = Math.max(0.001, mx - mn);
    arr.forEach((x, idx) => {
      const norm = arr.length === 1 ? 75 : Math.round(((vals[idx] - mn) / span) * 75 + 20);
      x.heat_norm = Math.max(15, Math.min(99, norm));
    });
  }
  return signals;
}

export async function collectMultiSourceSignals(db, { day, enabledSources, customFeeds = [] } = {}) {
  const cfg = db.getConfig();
  const sources = enabledSources || cfg.enabled_sources || {
    cn_hot: true,
    hn: true,
    reddit: true,
    news_rss: true,
    x: true,
  };
  const feeds = customFeeds.length ? customFeeds : (cfg.custom_rss_feeds || []);

  const report = {};
  const allSignals = [];

  const tasks = [];
  if (sources.hn !== false) {
    tasks.push(
      fetchHackerNewsSignals({ limit: 20, fetchComments: true })
        .then((list) => {
          report.hn = { ok: true, count: list.length };
          allSignals.push(...list);
        })
        .catch((e) => {
          report.hn = { ok: false, count: 0, error: e.message };
        })
    );
  }

  if (sources.reddit !== false) {
    tasks.push(
      fetchRedditSignals({ limit: 22, fetchComments: true })
        .then((list) => {
          report.reddit = { ok: true, count: list.length };
          allSignals.push(...list);
        })
        .catch((e) => {
          report.reddit = { ok: false, count: 0, error: e.message };
        })
    );
  }

  if (sources.news_rss !== false) {
    tasks.push(
      fetchNewsRssSignals({ customFeeds: feeds, perFeedLimit: 8 })
        .then((list) => {
          report.news_rss = { ok: true, count: list.length };
          allSignals.push(...list);
        })
        .catch((e) => {
          report.news_rss = { ok: false, count: 0, error: e.message };
        })
    );
  }

  if (sources.cn_hot !== false) {
    tasks.push(
      fetchCnHotSignals()
        .then(({ signals, subStatus }) => {
          report.cn_hot = { ok: signals.length > 0, count: signals.length, sub: subStatus };
          allSignals.push(...signals);
        })
        .catch((e) => {
          report.cn_hot = { ok: false, count: 0, error: e.message };
        })
    );
  }

  await Promise.allSettled(tasks);

  // Also pull existing X items from local DB for this day (from live sync or twitterapi.io)
  if (sources.x !== false && db) {
    const xItems = db.getItemsByDay(day, { includeHidden: false, minStage: 0, limit: 35 });
    const xSignals = xItems.map((it) => ({
      sig_id: `x:${it.tid}`,
      platform: 'x',
      source_name: `X @${it.author}`,
      lang: /[\u4e00-\u9fa5]/.test(it.text_en || '') ? 'zh' : 'en',
      title: it.claim_zh || String(it.text_en || '').slice(0, 120),
      summary: (it.text_zh || it.text_en || '').slice(0, 420),
      url: it.url,
      author: `@${it.author}`,
      heat_raw: Number(it.heat || 0) || (Number(it.likes || 0) + Number(it.replies || 0) * 2),
      comments_count: Number(it.replies || 0),
      controversy_hint: Math.max(30, Number(it.score || 60)),
      comments_sample: (it.crux_json?.pro_voice || it.crux_json?.con_voice)
        ? [
            it.crux_json?.pro_voice ? { author: '支持方热评', text: it.crux_json.pro_voice.zh, likes: it.crux_json.pro_voice.l || 0 } : null,
            it.crux_json?.con_voice ? { author: '反对方热评', text: it.crux_json.con_voice.zh, likes: it.crux_json.con_voice.l || 0 } : null,
          ].filter(Boolean)
        : [],
      published_at: it.posted_at || '',
    }));
    report.x = { ok: true, count: xSignals.length };
    allSignals.push(...xSignals);
  }

  normalizeWithinPlatform(allSignals);
  return { signals: allSignals, report };
}
