import crypto from 'node:crypto';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function hashId(str) {
  return crypto.createHash('sha1').update(String(str)).digest('hex').slice(0, 14);
}

function parseZhHeat(str) {
  const s = String(str || '').replace(/,/g, '');
  const m = s.match(/([\d.]+)\s*([亿万])?/);
  if (!m) return 0;
  let n = parseFloat(m[1]);
  if (m[2] === '亿') n *= 1e8;
  else if (m[2] === '万') n *= 1e4;
  return Math.round(n);
}

async function fetchJson(url, headers = {}, timeoutMs = 10000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function fetchZhihuHot(limit = 20) {
  // Primary: official public hot-list endpoint
  try {
    const j = await fetchJson(
      'https://www.zhihu.com/api/v3/feed/topstory/hot-lists/total?limit=30&desktop=true',
      { Referer: 'https://www.zhihu.com/hot' }
    );
    const list = j?.data || [];
    if (list.length > 0) {
      return list.slice(0, limit).map((item, idx) => {
        const t = item.target || {};
        const title = String(t.title || '').trim();
        const qid = t.id || hashId(title);
        const heat = parseZhHeat(item.detail_text) || Math.max(1000, (30 - idx) * 50000);
        const answerCount = Number(t.answer_count || 0);
        return {
          sig_id: `zhihu:${qid}`,
          platform: 'zhihu',
          source_name: '知乎热榜',
          lang: 'zh',
          title,
          summary: String(t.excerpt || '').trim().slice(0, 360),
          url: t.id ? `https://www.zhihu.com/question/${t.id}` : 'https://www.zhihu.com/hot',
          author: '知乎热议',
          heat_raw: heat,
          comments_count: answerCount,
          controversy_hint: Math.min(92, Math.max(45, 78 - idx)),
          comments_sample: [],
          published_at: '',
        };
      }).filter((x) => x.title);
    }
  } catch { /* fallback below */ }

  // Fallback: public hotboard aggregator
  const fb = await fetchJson('https://uapis.cn/api/v1/misc/hotboard?type=zhihu');
  const list = fb?.list || fb?.data || [];
  return list.slice(0, limit).map((item, idx) => {
    const title = String(item.title || '').trim();
    const url = item.url || item.mobileUrl || 'https://www.zhihu.com/hot';
    return {
      sig_id: `zhihu:${hashId(url + title)}`,
      platform: 'zhihu',
      source_name: '知乎热榜',
      lang: 'zh',
      title,
      summary: String(item.desc || item.excerpt || '').slice(0, 360),
      url,
      author: '知乎热议',
      heat_raw: parseZhHeat(item.hot_value || item.hot) || Math.max(1000, (30 - idx) * 40000),
      comments_count: 0,
      controversy_hint: Math.min(90, Math.max(45, 76 - idx)),
      comments_sample: [],
      published_at: '',
    };
  }).filter((x) => x.title);
}

async function fetchWeiboHot(limit = 20) {
  try {
    const j = await fetchJson('https://weibo.com/ajax/side/hotSearch', {
      Referer: 'https://weibo.com/',
    });
    const list = j?.data?.realtime || [];
    if (list.length > 0) {
      return list
        .filter((x) => !x.is_ad && (x.word || x.note))
        .slice(0, limit)
        .map((x, idx) => {
          const title = String(x.note || x.word).trim();
          const heat = Number(x.num || x.raw_hot || 0) || Math.max(10000, (30 - idx) * 80000);
          const isDebate = x.label_name === '沸' || x.label_name === '爆' || x.label_name === '热';
          return {
            sig_id: `weibo:${hashId(title)}`,
            platform: 'weibo',
            source_name: '微博热搜',
            lang: 'zh',
            title,
            summary: x.category ? `微博${x.category}热搜（热度 ${heat.toLocaleString('en-US')}）` : `微博热搜第 ${idx + 1} 位`,
            url: `https://s.weibo.com/weibo?q=${encodeURIComponent(`#${title}#`)}`,
            author: '微博热搜',
            heat_raw: heat,
            comments_count: 0,
            controversy_hint: isDebate ? 76 : Math.max(40, 68 - idx),
            comments_sample: [],
            published_at: '',
          };
        });
    }
  } catch { /* fallback below */ }

  const fb = await fetchJson('https://uapis.cn/api/v1/misc/hotboard?type=weibo');
  const list = fb?.list || fb?.data || [];
  return list.slice(0, limit).map((item, idx) => {
    const title = String(item.title || '').trim();
    return {
      sig_id: `weibo:${hashId(title)}`,
      platform: 'weibo',
      source_name: '微博热搜',
      lang: 'zh',
      title,
      summary: String(item.desc || `微博热搜第 ${idx + 1} 位`).slice(0, 300),
      url: item.url || `https://s.weibo.com/weibo?q=${encodeURIComponent(title)}`,
      author: '微博热搜',
      heat_raw: parseZhHeat(item.hot_value || item.hot) || Math.max(10000, (30 - idx) * 60000),
      comments_count: 0,
      controversy_hint: Math.max(40, 68 - idx),
      comments_sample: [],
      published_at: '',
    };
  }).filter((x) => x.title);
}

async function fetchBilibiliHot(limit = 15) {
  const j = await fetchJson('https://api.bilibili.com/x/web-interface/popular?ps=25&pn=1', {
    Referer: 'https://www.bilibili.com/',
  });
  const list = j?.data?.list || [];
  return list.slice(0, limit).map((v) => {
    const stat = v.stat || {};
    const views = Number(stat.view || 0);
    const replies = Number(stat.reply || 0);
    const likes = Math.max(1, Number(stat.like || 1));
    // High reply-to-like ratio on Bilibili often indicates debate/controversy
    const ratio = replies / likes;
    const controversy_hint = Math.max(25, Math.min(92, Math.round((ratio / 0.12) * 75)));
    return {
      sig_id: `bilibili:${v.bvid || v.aid}`,
      platform: 'bilibili',
      source_name: 'B站热门',
      lang: 'zh',
      title: String(v.title || '').trim(),
      summary: String(v.desc || v.rcmd_reason?.content || '').replace(/\s+/g, ' ').trim().slice(0, 320),
      url: v.short_link_v2 || `https://www.bilibili.com/video/${v.bvid}`,
      author: v.owner?.name || 'B站UP主',
      heat_raw: views + replies * 50,
      comments_count: replies,
      controversy_hint,
      comments_sample: [],
      published_at: v.pubdate
        ? new Date(v.pubdate * 1000).toISOString().replace('T', ' ').slice(0, 19)
        : '',
    };
  }).filter((x) => x.title);
}

async function fetchCommunityHotBoard(type, platform, sourceName, limit = 12) {
  const fb = await fetchJson(`https://uapis.cn/api/v1/misc/hotboard?type=${type}`);
  const list = fb?.list || fb?.data || [];
  return list.slice(0, limit).map((item, idx) => {
    const title = String(item.title || '').trim();
    const url = item.url || item.mobileUrl || '';
    return {
      sig_id: `${platform}:${hashId(url + title)}`,
      platform,
      source_name: sourceName,
      lang: 'zh',
      title,
      summary: String(item.desc || '').slice(0, 320),
      url,
      author: sourceName,
      heat_raw: parseZhHeat(item.hot_value || item.hot) || Math.max(1000, (20 - idx) * 10000),
      comments_count: 0,
      controversy_hint: Math.max(40, 72 - idx * 2),
      comments_sample: [],
      published_at: '',
    };
  }).filter((x) => x.title);
}

export async function fetchCnHotSignals() {
  const tasks = [
    { key: 'zhihu', fn: () => fetchZhihuHot(18) },
    { key: 'weibo', fn: () => fetchWeiboHot(18) },
    { key: 'bilibili', fn: () => fetchBilibiliHot(12) },
    { key: 'hupu', fn: () => fetchCommunityHotBoard('hupu', 'hupu', '虎扑热议', 10) },
    { key: 'douban', fn: () => fetchCommunityHotBoard('douban-group', 'douban', '豆瓣热议', 10) },
  ];

  const settled = await Promise.allSettled(tasks.map((t) => t.fn()));
  const signals = [];
  const subStatus = {};
  settled.forEach((res, i) => {
    const key = tasks[i].key;
    if (res.status === 'fulfilled') {
      signals.push(...res.value);
      subStatus[key] = { ok: true, count: res.value.length };
    } else {
      subStatus[key] = { ok: false, count: 0, error: res.reason?.message || 'failed' };
    }
  });
  return { signals, subStatus };
}
