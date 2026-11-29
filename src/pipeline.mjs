import * as cheerio from 'cheerio';
import { GROUPS, todayStr, nowIso, dayMinus, safeJsonParse } from './db.mjs';
import { collectMultiSourceSignals } from './sources/index.mjs';

const TWAPI_BASE = 'https://api.twitterapi.io';
const LIVE_BASE = 'https://gavinmind.com';

/* ------------------------------------------------------------------ Helpers */

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseIntClean(str) {
  const s = String(str || '').replace(/,/g, '').trim();
  const m = s.match(/([\d.]+)\s*([亿万kKmM])?/);
  if (!m) return 0;
  let n = parseFloat(m[1]);
  const unit = m[2];
  if (unit === '亿') n *= 100000000;
  else if (unit === '万') n *= 10000;
  else if (unit === 'k' || unit === 'K') n *= 1000;
  else if (unit === 'm' || unit === 'M') n *= 1000000;
  return Math.round(n);
}

/* ------------------------------------------------------------------ Live Site Sync */

async function fetchHtml(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'OpinionFront-Antigravity/1.0 (+https://gavinmind.com/front/)',
      'Accept': 'text/html,application/xhtml+xml',
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return await res.text();
}

function parseFrontHomeHtml(html, fallbackDay) {
  const $ = cheerio.load(html);
  const day = $('#frCal').attr('value') || fallbackDay || todayStr();

  // Funnel stats from .fr-meta: "07:04 更新 · 抓取 98 条 → 观点 23 条 · 下次 明早 07:00"
  const metaText = $('.fr-meta').first().text().replace(/\s+/g, ' ').trim();
  let ranTime = '';
  const tmMatch = metaText.match(/(\d{2}:\d{2})\s*更新/);
  if (tmMatch) ranTime = `${day} ${tmMatch[1]}:00`;
  const fetchedMatch = metaText.match(/抓取\s*([\d,]+)\s*条/);
  const opinionsMatch = metaText.match(/观点\s*([\d,]+)\s*条/);
  const fetched = fetchedMatch ? parseIntClean(fetchedMatch[1]) : 0;
  const opinions = opinionsMatch ? parseIntClean(opinionsMatch[1]) : 0;

  // Available recent dates from .fr-days a
  const recentDays = [];
  $('.fr-days a.fr-day').each((_, el) => {
    const href = $(el).attr('href') || '';
    const dm = href.match(/[?&]d=(\d{4}-\d{2}-\d{2})/);
    if (dm) recentDays.push(dm[1]);
  });

  // Today's 3 highlights
  const points = [];
  $('.fr-b1 ol li').each((_, el) => {
    const t = $(el).text().trim();
    if (t) points.push(t);
  });

  // Trending topics
  const topics = [];
  $('.fr-b2 .fr-topic').each((_, el) => {
    const name = $(el).attr('data-topic') || $(el).find('span').first().text().trim();
    const style = $(el).find('.fr-heat em').attr('style') || '';
    const wm = style.match(/width:\s*(\d+)%/);
    const heat = wm ? Number(wm[1]) : 50;
    if (name) topics.push({ name, heat });
  });

  // Opinion cards
  const items = [];
  $('article.fr-op').each((_, el) => {
    const card = $(el);
    const dataId = card.attr('data-id') || '';
    const grp = card.attr('data-grp') || '';
    const lane = card.attr('data-lane') || 'list';
    const topic = card.attr('data-topic') || '';
    const score = Number(card.attr('data-score') || 0);
    const heat = Number(card.attr('data-heat') || 0);

    const who = card.find('.fr-who');
    const author_name = who.find('b').first().text().trim();
    const metaSpan = who.children('span').not('.fr-av').not('.fr-pill').first().text().trim();
    const handleMatch = metaSpan.match(/@([A-Za-z0-9_]+)/);
    const author = handleMatch ? handleMatch[1] : author_name;
    const posted_label = metaSpan.includes('·') ? metaSpan.split('·').slice(1).join('·').trim() : '';

    const claimRaw = card.find('.fr-claim').first().text().trim();
    const claim_zh = claimRaw.replace(/^「/, '').replace(/」$/, '').trim();

    const origEl = card.find('.fr-orig').first();
    const text_en = origEl.find('.fr-en').text().trim();
    const origClone = origEl.clone();
    origClone.find('.fr-en').remove();
    const text_zh = origClone.text().replace(/^\s*中文[：:]\s*/, '').trim() || text_en;

    // Metrics: 回复, 引用, 赞, 回复比, 爆发
    let replies = 0, quotes = 0, likes = 0, burst = 1;
    card.find('.fr-sig > span').each((__, sp) => {
      const txt = $(sp).text().trim();
      const val = $(sp).find('b').text().trim();
      if (txt.startsWith('回复比')) return;
      if (txt.startsWith('回复')) replies = parseIntClean(val);
      else if (txt.startsWith('引用')) quotes = parseIntClean(val);
      else if (txt.startsWith('赞')) likes = parseIntClean(val);
      else if (txt.startsWith('爆发')) burst = parseFloat(val.replace(/×/g, '')) || 1;
    });

    // Crux & camps
    let crux = '';
    const cruxFull = card.find('.fr-crux .fr-crux-q').first().clone();
    if (cruxFull.length) {
      cruxFull.find('span, em').remove();
      crux = cruxFull.text().trim();
    } else {
      const cruxMini = card.find('.fr-crux-q--mini').first().clone();
      cruxMini.find('span, em').remove();
      crux = cruxMini.text().trim();
    }

    let pro_pct = 50;
    const barStyle = card.find('.fr-crux-bar em').attr('style') || '';
    const pm = barStyle.match(/width:\s*(\d+)%/);
    if (pm) {
      pro_pct = Number(pm[1]);
    } else {
      const miniEm = card.find('.fr-crux-q--mini em').text();
      const m2 = miniEm.match(/支持\s*(\d+)%/);
      if (m2) pro_pct = Number(m2[1]);
    }

    const parseCamp = (sel) => {
      const pts = [];
      card.find(`${sel} ol li`).each((__, li) => {
        const k = $(li).find('b').first().text().trim();
        const liClone = $(li).clone();
        liClone.find('b').first().remove();
        const t = liClone.text().replace(/^[：:]\s*/, '').trim();
        if (k && t) pts.push({ k, t });
      });
      let voice = null;
      const vText = card.find(`${sel} .fr-voice`).first().text().trim();
      if (vText) {
        const vm = vText.match(/[“"](.+?)[”"]\s*[（(]([\d.]+[kKmM]?)\s*赞[）)]/);
        if (vm) {
          voice = { zh: vm[1].trim(), l: parseIntClean(vm[2]) };
        }
      }
      return { pts, voice };
    };

    const proCamp = parseCamp('.fr-camp.pro');
    const conCamp = parseCamp('.fr-camp.con');

    let pro_zh = '';
    let con_zh = '';
    if (!proCamp.pts.length) {
      const pClone = card.find('.fr-camp.pro').first().clone();
      pClone.find('h4').remove();
      pro_zh = pClone.text().trim();
    } else {
      pro_zh = proCamp.pts.map((p) => `${p.k}：${p.t}`).join('；');
    }
    if (!conCamp.pts.length) {
      const cClone = card.find('.fr-camp.con').first().clone();
      cClone.find('h4').remove();
      con_zh = cClone.text().trim();
    } else {
      con_zh = conCamp.pts.map((p) => `${p.k}：${p.t}`).join('；');
    }

    // Original X URL & tid
    let url = '';
    card.find('a.fr-act').each((__, a) => {
      const href = $(a).attr('href') || '';
      if (href.includes('x.com/') || href.includes('twitter.com/')) url = href;
    });
    const tidMatch = url.match(/\/status\/(\d+)/);
    const tid = tidMatch ? tidMatch[1] : `live_${day}_${dataId || items.length}`;

    const crux_json = {
      pro: proCamp.pts,
      con: conCamp.pts,
      pro_voice: proCamp.voice,
      con_voice: conCamp.voice,
    };

    items.push({
      tid,
      day,
      lane,
      grp,
      author,
      author_name,
      url,
      text_en,
      text_zh,
      posted_label,
      likes,
      replies,
      quotes,
      burst,
      score,
      heat,
      stage: crux || proCamp.pts.length ? 3 : 2,
      topic,
      claim_zh,
      pro_zh,
      con_zh,
      pro_pct,
      crux,
      crux_json,
    });
  });

  return {
    day,
    fetched,
    opinions: opinions || items.length,
    points,
    topics,
    ran_at: ranTime || nowIso(),
    items,
    recentDays,
  };
}

function parseFrontAccountsHtml(html) {
  const $ = cheerio.load(html);
  const accounts = [];
  $('.fr-list[data-pane]').each((_, pane) => {
    const grp = $(pane).attr('data-pane') || 'tech';
    $(pane).find('.fr-acc').each((__, row) => {
      const name = $(row).find('.fr-t b').first().text().trim();
      const sub = $(row).find('.fr-t span').first().text().trim();
      const hm = sub.match(/@([A-Za-z0-9_]+)/);
      if (!hm) return;
      const handle = hm[1];
      let followers = 0;
      const fm = sub.match(/·\s*([\d.,]+\s*[亿万]?)\s*粉/);
      if (fm) followers = parseIntClean(fm[1]);
      const hitText = $(row).find('.fr-hit').first().text().trim();
      const hitM = hitText.match(/(\d+)/);
      const live_hits = hitM ? Number(hitM[1]) : 0;
      accounts.push({ handle, name, grp, followers, live_hits });
    });
  });
  return accounts;
}

export async function syncFromLiveSite(db, { daysCount = 4, specificDay = '', includeAccounts = true } = {}) {
  const syncedDays = [];
  let totalItems = 0;

  if (specificDay) {
    const html = await fetchHtml(`${LIVE_BASE}/front/?d=${encodeURIComponent(specificDay)}`);
    const parsed = parseFrontHomeHtml(html, specificDay);
    if (parsed.items.length > 0) {
      for (const it of parsed.items) db.upsertSyncedItem(it);
      db.upsertDay({
        day: parsed.day,
        fetched: parsed.fetched,
        opinions: parsed.opinions,
        points: parsed.points,
        topics: parsed.topics,
        ran_at: parsed.ran_at,
        source: 'live_sync',
      });
      syncedDays.push({ day: parsed.day, opinions: parsed.items.length });
      totalItems += parsed.items.length;
    }
  } else {
    const homeHtml = await fetchHtml(`${LIVE_BASE}/front/`);
    const latest = parseFrontHomeHtml(homeHtml);
    if (latest.items.length > 0) {
      for (const it of latest.items) db.upsertSyncedItem(it);
      db.upsertDay({
        day: latest.day,
        fetched: latest.fetched,
        opinions: latest.opinions,
        points: latest.points,
        topics: latest.topics,
        ran_at: latest.ran_at,
        source: 'live_sync',
      });
      syncedDays.push({ day: latest.day, opinions: latest.items.length });
      totalItems += latest.items.length;
    }

    const extraDays = latest.recentDays
      .filter((d) => d !== latest.day)
      .slice(0, Math.max(0, daysCount - 1));

    for (const d of extraDays) {
      try {
        const html = await fetchHtml(`${LIVE_BASE}/front/?d=${encodeURIComponent(d)}`);
        const parsed = parseFrontHomeHtml(html, d);
        if (parsed.items.length > 0) {
          for (const it of parsed.items) db.upsertSyncedItem(it);
          db.upsertDay({
            day: parsed.day,
            fetched: parsed.fetched,
            opinions: parsed.opinions,
            points: parsed.points,
            topics: parsed.topics,
            ran_at: parsed.ran_at,
            source: 'live_sync',
          });
          syncedDays.push({ day: parsed.day, opinions: parsed.items.length });
          totalItems += parsed.items.length;
        }
      } catch (e) {
        db.log(`同步 ${d} 失败：${e.message}`);
      }
    }
  }

  let syncedAccounts = 0;
  if (includeAccounts) {
    try {
      const accHtml = await fetchHtml(`${LIVE_BASE}/front/accounts/`);
      const accs = parseFrontAccountsHtml(accHtml);
      for (const a of accs) db.upsertSyncedAccount(a);
      syncedAccounts = accs.length;
    } catch (e) {
      db.log(`同步关注名单失败：${e.message}`);
    }
  }

  db.saveConfig({ last_sync_at: nowIso() });
  db.log(`现网同步完成：${syncedDays.length} 天 / ${totalItems} 条观点 / ${syncedAccounts} 位名单`);
  return { syncedDays, totalItems, syncedAccounts };
}

/* ------------------------------------------------------------------ twitterapi.io */

export async function twapiGet(db, apiPath, params = {}) {
  const cfg = db.getConfig();
  if (!cfg.twitterapi_key) {
    throw new Error('尚未配置 twitterapi.io Key（请在插件「设置」中填入，或先使用「同步现网日报」）');
  }
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  const url = `${TWAPI_BASE}${apiPath}${qs.toString() ? `?${qs.toString()}` : ''}`;
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'x-api-key': cfg.twitterapi_key },
        signal: AbortSignal.timeout(40000),
      });
      if (res.status === 429) {
        await sleep(3000);
        continue;
      }
      const txt = await res.text();
      let json;
      try { json = JSON.parse(txt); } catch { json = null; }
      if (res.status !== 200 || !json) {
        throw new Error(`twitterapi.io HTTP ${res.status}: ${txt.slice(0, 200)}`);
      }
      return json;
    } catch (e) {
      lastErr = e;
      await sleep(2000);
    }
  }
  throw lastErr || new Error('无法连接 twitterapi.io');
}

export async function checkBalance(db) {
  const cfg = db.getConfig();
  if (!cfg.twitterapi_key) return null;
  try {
    const j = await twapiGet(db, '/oapi/my/info');
    if (j && j.recharge_credits !== undefined) {
      const bal = Number(j.recharge_credits || 0) + Number(j.total_bonus_credits || 0);
      db.saveConfig({ last_balance: bal, last_balance_at: nowIso() });
      return bal;
    }
  } catch {
    return cfg.last_balance ?? null;
  }
  return null;
}

export async function twapiSearch(db, query, max = 100, queryType = 'Latest') {
  const out = [];
  let cursor = '';
  for (let page = 0; page < 20 && out.length < max; page++) {
    let j;
    try {
      j = await twapiGet(db, '/twitter/tweet/advanced_search', { query, queryType, cursor });
    } catch (e) {
      db.log(`搜索失败：${e.message}`);
      break;
    }
    const tweets = Array.isArray(j.tweets) ? j.tweets : [];
    out.push(...tweets);
    if (!j.has_next_page || !j.next_cursor || tweets.length === 0) break;
    cursor = j.next_cursor;
  }
  return out;
}

export async function fetchRepliesForItem(db, item) {
  const cached = safeJsonParse(
    db.db.prepare('SELECT replies_json FROM items WHERE id = ?').get(item.id)?.replies_json,
    []
  );
  if (Array.isArray(cached) && cached.length > 0) return cached;

  const cfg = db.getConfig();
  if (!cfg.twitterapi_key || !/^\d+$/.test(String(item.tid))) return [];

  try {
    const j = await twapiGet(db, '/twitter/tweet/replies/v2', {
      tweetId: item.tid,
      queryType: 'Likes',
    });
    const tweets = Array.isArray(j.tweets) ? j.tweets.slice(0, 30) : [];
    const replies = tweets.map((x) => ({
      l: Number(x.likeCount || 0),
      t: String(x.text || '').replace(/^(@\w+\s+)+/, '').slice(0, 280),
    }));
    db.db.prepare('UPDATE items SET replies_json = ? WHERE id = ?')
      .run(JSON.stringify(replies), item.id);
    return replies;
  } catch (e) {
    db.log(`抓取回复失败 (#${item.id}): ${e.message}`);
    return [];
  }
}

/* ------------------------------------------------------------------ Scoring (Exact D4 Formula) */

export function scoreDay(db, day) {
  const rows = db.db
    .prepare('SELECT id, author, likes, replies, quotes, rts FROM items WHERE day = ?')
    .all(day);
  const since = dayMinus(30);
  const hist = db.db
    .prepare('SELECT LOWER(author) AS a, (likes + replies + quotes) AS e FROM items WHERE day >= ?')
    .all(since);

  const byAuthor = new Map();
  for (const h of hist) {
    if (!byAuthor.has(h.a)) byAuthor.set(h.a, []);
    byAuthor.get(h.a).push(Number(h.e) || 0);
  }
  const med = new Map();
  for (const [k, arr] of byAuthor.entries()) {
    arr.sort((a, b) => a - b);
    med.set(k, arr.length >= 3 ? Math.max(1, arr[Math.floor(arr.length / 2)]) : 0);
  }

  const upd = db.db.prepare('UPDATE items SET score = ?, burst = ?, heat = ? WHERE id = ?');
  for (const r of rows) {
    const likes = Math.max(1, Number(r.likes) || 0);
    const replies = Number(r.replies) || 0;
    const quotes = Number(r.quotes) || 0;
    const rts = Number(r.rts) || 0;

    const rr = Math.min(100, (replies / likes / 0.5) * 100);
    const qr = Math.min(100, (quotes / likes / 0.06) * 100);
    const e = (Number(r.likes) || 0) + replies + quotes;
    const m = med.get(String(r.author || '').toLowerCase()) || 0;
    const burst = m ? e / m : 1;
    const bn = burst > 1 ? Math.min(100, (Math.log2(burst) / 4) * 100) : 0;
    const raw = m ? 0.45 * rr + 0.30 * qr + 0.25 * bn : (0.45 * rr + 0.30 * qr) / 0.75;
    const vol = Math.min(1, Math.log10(1 + replies) / 3);
    const score = Math.max(0, Math.min(99, Math.round(raw * vol)));
    const heat = (Number(r.likes) || 0) + 2 * replies + 3 * quotes + rts;
    upd.run(score, Math.round(burst * 10) / 10, heat, r.id);
  }
  return rows.length;
}

/* ------------------------------------------------------------------ Digest Topics Calculation */

export function recomputeDigestMeta(db, day, { fetched, points, source } = {}) {
  const rows = db.db
    .prepare('SELECT topic, claim_zh, score, heat, author FROM items WHERE day = ? AND stage >= 2 AND hidden = 0 ORDER BY score DESC LIMIT 30')
    .all(day);
  const opsRow = db.db.prepare('SELECT COUNT(*) AS n FROM items WHERE day = ? AND stage >= 2').get(day);
  const opinions = Number(opsRow?.n || 0);

  const topicWeights = new Map();
  for (const r of rows) {
    if (!r.topic) continue;
    const w = (topicWeights.get(r.topic) || 0) + Number(r.score) + Math.log(1 + Number(r.heat)) * 3;
    topicWeights.set(r.topic, w);
  }
  const sortedTopics = [...topicWeights.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const mx = sortedTopics.length ? sortedTopics[0][1] : 1;
  const topics = sortedTopics.map(([name, w]) => ({ name, heat: Math.round((w / mx) * 92) }));

  const existing = db.getDayRow(day);
  db.upsertDay({
    day,
    fetched: fetched ?? existing?.fetched ?? opinions,
    opinions,
    points: points ?? existing?.points ?? [],
    topics,
    ran_at: nowIso(),
    source: source || existing?.source || 'local',
  });
  return { opinions, topics };
}

/* ------------------------------------------------------------------ Fetch X Pipeline */

export async function fetchXCandidates(db, { day = todayStr(), lane = 'both' } = {}) {
  const before = await checkBalance(db);
  if (before !== null && before < 30000) {
    throw new Error(`twitterapi.io 余额不足（剩余 ${before} credits，一轮约需 25,000 credits）`);
  }

  const since = Math.floor(Date.now() / 1000) - 86400;
  let fetched = 0;

  if (lane === 'both' || lane === 'list') {
    const accs = db.getAccounts(true);
    const byGrp = {};
    for (const a of accs) {
      if (!byGrp[a.grp]) byGrp[a.grp] = [];
      byGrp[a.grp].push(a.handle);
    }
    for (const [grp, handles] of Object.entries(byGrp)) {
      for (let i = 0; i < handles.length; i += 12) {
        const chunk = handles.slice(i, i + 12);
        const q = `(${chunk.map((h) => `from:${h}`).join(' OR ')}) min_faves:300 -filter:replies -filter:retweets since_time:${since}`;
        const tw = await twapiSearch(db, q, 120, 'Latest');
        for (const x of tw) db.upsertTweet(x, 'list', grp, day);
        fetched += tw.length;
      }
    }
    db.log(`名单线（${accs.length} 人）抓到 ${fetched} 条`);
  }

  let webFetched = 0;
  if (lane === 'both' || lane === 'web') {
    const sig = '"unpopular opinion" OR "hot take" OR "most people" OR overrated OR underrated OR "nobody talks about" OR "hard truth" OR "the real reason" OR "is a scam" OR "stop telling"';
    const dom = 'AI OR startup OR founders OR career OR college OR wealth OR rich OR "remote work" OR marriage OR dating OR productivity OR education';
    const f = `-filter:replies -filter:retweets since_time:${since}`;
    const queries = [
      `(${sig}) min_faves:1500 min_replies:200 lang:en ${f}`,
      `(${dom}) min_faves:5000 min_replies:500 lang:en ${f}`,
      `min_faves:800 min_replies:200 lang:zh ${f}`,
    ];
    for (const q of queries) {
      const tw = await twapiSearch(db, q, 80, 'Top');
      for (const x of tw) {
        const h = String(x.author?.userName || '').toLowerCase();
        const inList = db.db.prepare('SELECT grp FROM accounts WHERE LOWER(handle) = ?').get(h);
        db.upsertTweet(x, inList ? 'list' : 'web', inList ? inList.grp : '', day);
      }
      webFetched += tw.length;
    }
    fetched += webFetched;
    db.log(`全网线抓到 ${webFetched} 条`);
  }

  const scored = scoreDay(db, day);
  const prev = db.getDayRow(day);
  db.upsertDay({
    day,
    fetched: (prev?.fetched || 0) + fetched,
    opinions: prev?.opinions || 0,
    ran_at: nowIso(),
    source: 'local',
  });

  const after = await checkBalance(db);
  if (before !== null && after !== null) {
    const cost = Math.max(0, before - after);
    db.db.prepare('UPDATE days SET cost_credits = cost_credits + ? WHERE day = ?').run(cost, day);
  }

  const pending = db.getPendingCounts(day);
  return { day, fetched, webFetched, scored, pending, balance: after };
}

export async function fetchMultiSourceCandidates(db, { day = todayStr(), enabledSources, customFeeds } = {}) {
  const cfg = db.getConfig();
  const baseSources = enabledSources || cfg.enabled_sources || {
    cn_hot: true,
    hn: true,
    reddit: true,
    news_rss: true,
  };
  // X is handled separately by syncFromLiveSite / fetchXCandidates
  const { signals, report } = await collectMultiSourceSignals(db, {
    day,
    enabledSources: { ...baseSources, x: false },
    customFeeds,
  });
  let fetched = 0;
  for (const sig of signals) {
    db.upsertMultiSourceSignalAsItem(sig, day);
    fetched++;
  }
  const prev = db.getDayRow(day);
  db.upsertDay({
    day,
    fetched: (prev?.fetched || 0) + fetched,
    opinions: prev?.opinions || 0,
    ran_at: nowIso(),
    source: prev?.source || 'local',
  });
  const rep = Object.entries(report)
    .filter(([k]) => k !== 'x')
    .map(([k, v]) => `${k}:${v.count}`)
    .join(' / ');
  db.log(`多源热点采集完成（${day}）：入库 ${fetched} 条候选（${rep}）`);
  const pending = db.getPendingCounts(day);
  return { day, fetched, report, pending };
}

/* ------------------------------------------------------------------ Optional Auto-LLM (DeepSeek / OpenAI-compatible) */

async function callOpenAICompatible(db, prompt, maxTokens = 4000, expectObj = false) {
  const cfg = db.getConfig();
  if (!cfg.deepseek_key) throw new Error('未配置 DeepSeek/LLM API Key');
  const base = cfg.deepseek_base_url.replace(/\/+$/, '');
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.deepseek_key}`,
    },
    body: JSON.stringify({
      model: cfg.deepseek_model || 'deepseek-chat',
      messages: [{ role: 'user', content: prompt }],
      max_tokens: maxTokens,
      temperature: 0.3,
    }),
    signal: AbortSignal.timeout(90000),
  });
  if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  let raw = String(j.choices?.[0]?.message?.content || '').trim();
  raw = raw.replace(/^```(?:json)?/gm, '').replace(/```$/gm, '').trim();
  const a = raw.indexOf(expectObj ? '{' : '[');
  const b = raw.lastIndexOf(expectObj ? '}' : ']');
  if (a === -1 || b === -1) throw new Error('模型未返回有效 JSON');
  return JSON.parse(raw.slice(a, b + 1));
}

export async function runAutoLLM(db, day = todayStr(), { limitClassify = 100, limitDeep = 40 } = {}) {
  // Stage 1: Classify
  const rawRows = db.db.prepare(`
    SELECT id, lane, grp, author, author_name, text_en FROM items
    WHERE day = ? AND stage = 0 AND (lane = 'multi' OR (replies >= 60 AND LENGTH(text_en) >= 30))
    ORDER BY score + 6 * LOG10(heat + 1) DESC LIMIT ?
  `).all(day, limitClassify);

  const grpsText = Object.entries(GROUPS).map(([k, v]) => `${k}=${v}`).join('，');
  let classified = 0;
  const queue = [];
  for (let i = 0; i < rawRows.length; i += 12) queue.push(rawRows.slice(i, i + 12));

  while (queue.length > 0) {
    const chunk = queue.shift();
    const list = chunk.map((r) => ({
      id: Number(r.id),
      source: r.lane === 'multi' ? r.author_name : `@${r.author}`,
      text: String(r.text_en || '').replace(/https?:\/\/\S+/g, '').slice(0, 700),
    }));
    const prompt =
      '下面是今天来自 X 及全网多源（知乎、微博、B站、虎扑、Hacker News、Reddit、主流新闻）的热点事件、新闻与观点。逐条以【争议程度】为核心标准判断它是不是值得中文观点型博主拿来讨论的高争议内容：涵盖科技与 AI、商业与创业、职业与财富、教育、社会与文化、公共政策，且存在明显的立场分裂或可辩论张力。\n' +
      '以下都不算：一边倒无争议的纯灾害/促销/广告/活动通知、个人日常寒暄、玩梗表情、猎奇八卦、只有链接。\n' +
      '对每一条输出 JSON 数组元素：{"id":数字,"op":true/false,"claim":"一句犀利、有吸引力的中文核心论点或冲突标题，不超过 40 字，不加引号","zh":"完整且有吸引力的中文阐释/背景还原（80-140 字，原文是英文则忠实翻译并补全语境，原文是热搜/新闻则交代清楚来龙去脉与冲突点）","topic":"2-6 字中文话题名，如 AI 安全、远程办公","grp":"分组键"}\n' +
      `op=false 时 claim/zh 可留空。分组键只能是：${grpsText}（中文热点/作者一律 zh）。\n只输出 JSON 数组。\n\n` +
      JSON.stringify(list);
    try {
      const out = await callOpenAICompatible(db, prompt, 6000, false);
      classified += applyClassification(db, day, out);
    } catch (e) {
      if (chunk.length > 1) {
        const half = Math.ceil(chunk.length / 2);
        queue.unshift(chunk.slice(0, half), chunk.slice(half));
      } else {
        db.log(`筛观点失败 (#${chunk[0].id}): ${e.message}`);
      }
    }
  }

  // Stage 2: Deep read
  const stage2Rows = db.db.prepare(
    'SELECT * FROM items WHERE day = ? AND stage = 2 ORDER BY score DESC LIMIT ?'
  ).all(day, limitDeep);
  let deepRead = 0;

  for (const r of stage2Rows) {
    let replies = safeJsonParse(r.replies_json, []);
    if (r.lane !== 'multi' && (!Array.isArray(replies) || replies.length === 0)) {
      replies = await fetchRepliesForItem(db, r);
    }
    const lines = replies.map((x, idx) => `#${idx + 1} (${x.l} 赞) ${x.t}`);
    const prompt =
      `一条来自 ${r.lane === 'multi' ? r.author_name : `@${r.author}`} 的高争议内容：\n原文/素材：${r.text_en}\n中文论点：${r.claim_zh}\n\n` +
      (lines.length ? `热门评论/回复（#编号）：\n${lines.join('\n')}\n\n` : '（暂无评论样本：请基于事件核心矛盾完整还原正反双方真实立论，比例保守估计，pro_voice/con_voice 留 null）\n\n') +
      '任务：提炼这场争论的焦点，观点阐述必须完整且具吸引力。输出一个 JSON 对象：\n{\n' +
      '"crux":"一句中文问句，直击双方真正在争什么（不是复述原帖），30 字内",\n' +
      '"pro_pct":支持原观点/正方的比例大约占百分之几（整数）,\n' +
      '"pro_points":[{"k":"正方论点关键词，2-6 字","t":"完整且有逻辑张力的一句话阐释，45 字内"}],\n' +
      '"con_points":[同上，反对方 2-3 条],\n' +
      '"pro_voice":{"n":支持方赞数最高回复的#编号,"zh":"中文翻译，45 字内"} 或 null,\n' +
      '"con_voice":{同上，反对方} 或 null,\n' +
      '"pro":"支持方一句话总括，60 字内","con":"反对方一句话总括，60 字内",\n' +
      '"angles":["给中文观点型博主的 2-3 个切入角度，每条 55 字内：反着写、本土化或延伸"],\n' +
      '"quote":"一句极具传播力的语录卡金句，22 字内"\n}\n只输出 JSON。';
    try {
      const out = await callOpenAICompatible(db, prompt, 3000, true);
      applyDeepRead(db, day, [{ id: Number(r.id), ...out }]);
      deepRead++;
    } catch (e) {
      db.log(`深读失败 (#${r.id}): ${e.message}`);
    }
  }

  // Stage 3: Digest highlights
  const topOps = db.getItemsByDay(day, { includeHidden: false, minStage: 2, limit: 30 });
  let points = [];
  if (topOps.length > 0) {
    const list = topOps.map((r) => `[${r.topic}] ${r.lane === 'multi' ? r.author_name : `@${r.author}`}：${r.claim_zh}（争议度 ${r.score}）`);
    try {
      const p = await callOpenAICompatible(
        db,
        `以下是今天全网及 X 上争议最大的热点与观点（按争议度排）：\n${list.join('\n')}\n\n写 3 句中文「今日要点」，每句 45 字内，概括今天最大的几场争论各是谁和谁在吵什么、哪个适合中文博主本土化。输出 JSON 字符串数组。`,
        1200,
        false
      );
      if (Array.isArray(p)) points = p.filter((x) => typeof x === 'string').slice(0, 3);
    } catch (e) {
      db.log(`生成今日要点失败：${e.message}`);
    }
  }

  const digest = recomputeDigestMeta(db, day, { points, source: 'local' });
  db.log(`自动 AI 处理完成：筛 ${classified} 条 / 深读 ${deepRead} 条 / 观点 ${digest.opinions} 条`);
  return { classified, deepRead, opinions: digest.opinions, points };
}

/* ------------------------------------------------------------------ Antigravity Agent-Driven Pipeline Helpers */

export async function getPendingForAI(db, { day = todayStr(), stage = 0, limit = 15, fetchReplies = true } = {}) {
  if (stage === 0) {
    const rows = db.db.prepare(`
      SELECT id, tid, lane, grp, author, author_name, likes, replies, quotes, score, heat, text_en
      FROM items
      WHERE day = ? AND stage = 0 AND (lane = 'multi' OR (replies >= 60 AND LENGTH(text_en) >= 30))
      ORDER BY score + 6 * LOG10(heat + 1) DESC LIMIT ?
    `).all(day, limit);
    return rows.map((r) => ({
      id: Number(r.id),
      author: r.lane === 'multi' ? r.author_name : `@${r.author}`,
      lane: r.lane,
      grp: r.grp,
      score: Number(r.score),
      likes: Number(r.likes),
      replies: Number(r.replies),
      text: String(r.text_en || '').slice(0, 700),
    }));
  }

  // stage === 2: deep read candidates (with cached or freshly fetched top-30 replies)
  const rows = db.db.prepare(
    'SELECT * FROM items WHERE day = ? AND stage = 2 ORDER BY score DESC LIMIT ?'
  ).all(day, limit);

  const out = [];
  for (const r of rows) {
    let replies = safeJsonParse(r.replies_json, []);
    if (fetchReplies && r.lane !== 'multi' && (!Array.isArray(replies) || replies.length === 0)) {
      replies = await fetchRepliesForItem(db, r);
    }
    out.push({
      id: Number(r.id),
      author: `@${r.author}`,
      score: Number(r.score),
      claim_zh: r.claim_zh,
      text_en: r.text_en,
      text_zh: r.text_zh,
      replies: replies.map((x, idx) => ({ n: idx + 1, l: x.l, t: x.t })),
    });
  }
  return out;
}

export function applyClassification(db, day, results) {
  let done = 0;
  const getRow = db.db.prepare('SELECT id, lane, grp FROM items WHERE id = ?');
  const upd = db.db.prepare(`
    UPDATE items SET stage = ?, claim_zh = ?, text_zh = ?, topic = ?, grp = ?, updated = ? WHERE id = ?
  `);
  const now = nowIso();
  for (const o of Array.isArray(results) ? results : []) {
    const id = Number(o.id || 0);
    if (!id) continue;
    const row = getRow.get(id);
    if (!row) continue;
    const op = Boolean(o.op && o.claim);
    const nextGrp = (row.lane === 'web' || !row.grp) && GROUPS[o.grp] ? o.grp : row.grp;
    upd.run(
      op ? 2 : 1,
      op ? String(o.claim || '').replace(/^[\s"“”「」]+|[\s"“”「」]+$/g, '').slice(0, 120) : '',
      op ? String(o.zh || '') : '',
      op ? String(o.topic || '').slice(0, 30) : '',
      nextGrp || 'tech',
      now,
      id
    );
    done++;
  }
  recomputeDigestMeta(db, day);
  return done;
}

export function applyDeepRead(db, day, results) {
  let done = 0;
  const getReplies = db.db.prepare('SELECT replies_json FROM items WHERE id = ?');
  const upd = db.db.prepare(`
    UPDATE items SET
      stage = 3, crux = ?, crux_json = ?, pro_zh = ?, con_zh = ?,
      pro_pct = ?, angles = ?, quote_line = ?, updated = ?
    WHERE id = ?
  `);
  const now = nowIso();

  for (const o of Array.isArray(results) ? results : []) {
    const id = Number(o.id || 0);
    if (!id) continue;
    const row = getReplies.get(id);
    if (!row) continue;
    const replies = safeJsonParse(row.replies_json, []);

    const normPts = (arr) =>
      (Array.isArray(arr) ? arr : [])
        .slice(0, 3)
        .filter((p) => p && p.k && p.t)
        .map((p) => ({ k: String(p.k).slice(0, 16), t: String(p.t).slice(0, 80) }));

    const normVoice = (v) => {
      if (!v || !v.zh) return null;
      if (v.n) {
        const idx = Number(v.n) - 1;
        if (replies[idx]) {
          return { zh: String(v.zh).slice(0, 80), l: Number(replies[idx].l || 0) };
        }
        return null;
      }
      if (v.l !== undefined) return { zh: String(v.zh).slice(0, 80), l: Number(v.l || 0) };
      return null;
    };

    const cj = {
      pro: normPts(o.pro_points),
      con: normPts(o.con_points),
      pro_voice: normVoice(o.pro_voice),
      con_voice: normVoice(o.con_voice),
    };
    const angles = (Array.isArray(o.angles) ? o.angles : [])
      .filter((x) => typeof x === 'string' && x.trim())
      .slice(0, 3);

    upd.run(
      String(o.crux || '').trim().slice(0, 120),
      JSON.stringify(cj),
      String(o.pro || '').slice(0, 300),
      String(o.con || '').slice(0, 300),
      Math.max(0, Math.min(100, Number(o.pro_pct ?? 50))),
      JSON.stringify(angles),
      String(o.quote || o.quote_line || '').slice(0, 120),
      now,
      id
    );
    done++;
  }
  recomputeDigestMeta(db, day);
  return done;
}
