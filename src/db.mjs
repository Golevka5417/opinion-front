import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const GROUPS = {
  tech: '科技/AI',
  invest: '创业投资',
  biz: '商业营销',
  culture: '社会文化',
  zh: '中文圈',
};

export const ISSUE_CATEGORIES = {
  tech: '科技/AI',
  biz: '商业/经济',
  society: '社会/文化',
  policy: '公共/国际',
  life: '职场/生活',
};

export const PLATFORM_LABELS = {
  x: 'X',
  zhihu: '知乎',
  weibo: '微博',
  bilibili: 'B站',
  hupu: '虎扑',
  douban: '豆瓣',
  hn: 'HN',
  reddit: 'Reddit',
  news: '新闻',
  rss: 'RSS',
};

export const SEED_ACCOUNTS = {
  tech: [
    'elonmusk', 'sama', 'ylecun', 'GaryMarcus', 'karpathy', 'AndrewYNg',
    'demishassabis', 'emollick', 'levelsio', 'dhh', 'tszzl', 'satyanadella',
    'gdb', 'AravSrinivas', 'alexandr_wang', 'mustafasuleyman', 'ESYudkowsky',
    'fchollet', 'bindureddy', 'JeffDean', 'sundarpichai',
  ],
  invest: [
    'paulg', 'naval', 'pmarca', 'balajis', 'chamath', 'DavidSacks', 'Jason',
    'garrytan', 'bhorowitz', 'VitalikButerin', 'saylor', 'cdixon', 'eladgil',
    'shl', 'patrickc', 'collision', 'BillAckman',
  ],
  biz: [
    'AlexHormozi', 'codie_sanchez', 'SahilBloom', 'thedankoe', 'garyvee',
    'MrBeast', 'ShaanVP', 'dickiebush', 'JamesClear', 'morganhousel',
    'profgalloway', 'tferriss', 'george__mack', 'Nicolascole77', 'thejustinwelsh',
  ],
  culture: [
    'jordanbpeterson', 'nntaleb', 'SamHarrisOrg', 'RichardDawkins',
    'lexfridman', 'joerogan', 'noahpinion', 'mattyglesias', 'NateSilver538',
    'tylercowen', 'waitbutwhy', 'hubermanlab', 'DouglasKMurray',
  ],
  zh: [
    'dotey', 'op7418', 'vista8', 'HuXijin_GT', 'wangzhian8848', 'fangshimin',
  ],
};

export function todayStr() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(now);
}

export function nowIso() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);
  return parts;
}

export function dayMinus(days) {
  const d = new Date(Date.now() - days * 86400 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function formatCount(n) {
  const v = Number(n) || 0;
  if (v >= 100000000) return `${(v / 100000000).toFixed(1).replace(/\.0$/, '')} 亿`;
  if (v >= 10000) return `${(v / 10000).toFixed(v >= 1000000 ? 0 : 1).replace(/\.0$/, '')} 万`;
  return v.toLocaleString('en-US');
}

export function safeJsonParse(str, fallback) {
  if (!str) return fallback;
  try {
    const parsed = JSON.parse(str);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export class FrontDB {
  constructor(dataDir) {
    this.dataDir = dataDir || path.join(os.homedir(), '.gemini', 'config', 'plugins', 'opinion-front', 'data');
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.configPath = path.join(this.dataDir, 'config.json');
    this.dbPath = path.join(this.dataDir, 'front.sqlite');
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.initSchema();
    this.seedAccountsIfEmpty();
  }

  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tid TEXT UNIQUE NOT NULL,
        day TEXT NOT NULL,
        lane TEXT NOT NULL DEFAULT 'list',
        grp TEXT NOT NULL DEFAULT '',
        author TEXT NOT NULL DEFAULT '',
        author_name TEXT NOT NULL DEFAULT '',
        followers INTEGER NOT NULL DEFAULT 0,
        url TEXT NOT NULL DEFAULT '',
        text_en TEXT NOT NULL DEFAULT '',
        lang TEXT NOT NULL DEFAULT '',
        posted_at TEXT DEFAULT NULL,
        posted_label TEXT NOT NULL DEFAULT '',
        likes INTEGER NOT NULL DEFAULT 0,
        replies INTEGER NOT NULL DEFAULT 0,
        quotes INTEGER NOT NULL DEFAULT 0,
        rts INTEGER NOT NULL DEFAULT 0,
        views INTEGER NOT NULL DEFAULT 0,
        burst REAL NOT NULL DEFAULT 1,
        score INTEGER NOT NULL DEFAULT 0,
        heat INTEGER NOT NULL DEFAULT 0,
        stage INTEGER NOT NULL DEFAULT 0,
        topic TEXT NOT NULL DEFAULT '',
        claim_zh TEXT NOT NULL DEFAULT '',
        text_zh TEXT NOT NULL DEFAULT '',
        pro_zh TEXT NOT NULL DEFAULT '',
        con_zh TEXT NOT NULL DEFAULT '',
        pro_pct INTEGER NOT NULL DEFAULT 50,
        angles TEXT NOT NULL DEFAULT '[]',
        quote_line TEXT NOT NULL DEFAULT '',
        crux TEXT NOT NULL DEFAULT '',
        crux_json TEXT NOT NULL DEFAULT '{}',
        replies_json TEXT NOT NULL DEFAULT '[]',
        saved INTEGER NOT NULL DEFAULT 0,
        hidden INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'local',
        updated TEXT DEFAULT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_items_day_stage ON items(day, stage, score DESC);
      CREATE INDEX IF NOT EXISTS idx_items_author ON items(LOWER(author));

      CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        handle TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        grp TEXT NOT NULL DEFAULT 'tech',
        followers INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        live_hits INTEGER NOT NULL DEFAULT 0,
        added TEXT DEFAULT NULL
      );

      CREATE TABLE IF NOT EXISTS days (
        day TEXT PRIMARY KEY,
        fetched INTEGER NOT NULL DEFAULT 0,
        opinions INTEGER NOT NULL DEFAULT 0,
        points TEXT NOT NULL DEFAULT '[]',
        topics TEXT NOT NULL DEFAULT '[]',
        ran_at TEXT DEFAULT NULL,
        cost_credits INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'local'
      );

      CREATE TABLE IF NOT EXISTS saved_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_id INTEGER DEFAULT NULL,
        issue_id INTEGER DEFAULT NULL,
        kind TEXT NOT NULL,
        day TEXT NOT NULL,
        author TEXT NOT NULL DEFAULT '',
        score INTEGER NOT NULL DEFAULT 0,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        url TEXT NOT NULL DEFAULT '',
        md_path TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_saved_notes_kind ON saved_notes(kind, created_at DESC);

      CREATE TABLE IF NOT EXISTS raw_signals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sig_id TEXT UNIQUE NOT NULL,
        day TEXT NOT NULL,
        platform TEXT NOT NULL,
        source_name TEXT NOT NULL DEFAULT '',
        lang TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL DEFAULT '',
        author TEXT NOT NULL DEFAULT '',
        heat_raw REAL NOT NULL DEFAULT 0,
        heat_norm INTEGER NOT NULL DEFAULT 50,
        comments_count INTEGER NOT NULL DEFAULT 0,
        controversy_hint INTEGER NOT NULL DEFAULT 50,
        comments_sample TEXT NOT NULL DEFAULT '[]',
        published_at TEXT NOT NULL DEFAULT '',
        status INTEGER NOT NULL DEFAULT 0,
        issue_id INTEGER DEFAULT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_signals_day_status ON raw_signals(day, status, controversy_hint DESC);

      CREATE TABLE IF NOT EXISTS issues (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        issue_key TEXT UNIQUE NOT NULL,
        day TEXT NOT NULL,
        title TEXT NOT NULL,
        hook TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'tech',
        controversy_score INTEGER NOT NULL DEFAULT 0,
        heat_score INTEGER NOT NULL DEFAULT 0,
        pro_pct INTEGER NOT NULL DEFAULT 50,
        platforms_json TEXT NOT NULL DEFAULT '[]',
        background TEXT NOT NULL DEFAULT '',
        debate_motion TEXT NOT NULL DEFAULT '',
        pro_case_json TEXT NOT NULL DEFAULT '{}',
        con_case_json TEXT NOT NULL DEFAULT '{}',
        cross_exam_json TEXT NOT NULL DEFAULT '[]',
        third_view TEXT NOT NULL DEFAULT '',
        creator_kit_json TEXT NOT NULL DEFAULT '{}',
        sources_json TEXT NOT NULL DEFAULT '[]',
        saved INTEGER NOT NULL DEFAULT 0,
        hidden INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_issues_day_score ON issues(day, controversy_score DESC, heat_score DESC);
    `);

    // Safe migrations for existing SQLite databases created by v1.0
    const tryAlter = (sql) => {
      try { this.db.exec(sql); } catch { /* column already exists */ }
    };
    tryAlter('ALTER TABLE days ADD COLUMN signals_count INTEGER NOT NULL DEFAULT 0');
    tryAlter('ALTER TABLE days ADD COLUMN issues_count INTEGER NOT NULL DEFAULT 0');
    tryAlter("ALTER TABLE days ADD COLUMN issue_points TEXT NOT NULL DEFAULT '[]'");
    tryAlter('ALTER TABLE saved_notes ADD COLUMN issue_id INTEGER DEFAULT NULL');
  }

  seedAccountsIfEmpty() {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM accounts').get();
    if (row && Number(row.n) > 0) return;
    const now = nowIso();
    const stmt = this.db.prepare(
      'INSERT OR IGNORE INTO accounts (handle, grp, added) VALUES (?, ?, ?)'
    );
    for (const [grp, handles] of Object.entries(SEED_ACCOUNTS)) {
      for (const h of handles) {
        stmt.run(h, grp, now);
      }
    }
  }

  /* ---------------- Config & Logs ---------------- */

  getConfig() {
    let cfg = {};
    if (fs.existsSync(this.configPath)) {
      cfg = safeJsonParse(fs.readFileSync(this.configPath, 'utf8'), {});
    }
    const defaultIcloudRoot = path.join(os.homedir(), 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
    const icloudAvailable = fs.existsSync(defaultIcloudRoot);
    return {
      twitterapi_key: cfg.twitterapi_key || process.env.OPINION_FRONT_TWAPI_KEY || '',
      deepseek_key: cfg.deepseek_key || process.env.DEEPSEEK_API_KEY || '',
      deepseek_base_url: cfg.deepseek_base_url || 'https://api.deepseek.com',
      deepseek_model: cfg.deepseek_model || 'deepseek-chat',
      export_dir: cfg.export_dir || path.join(this.dataDir, 'archive'),
      poster_brand: cfg.poster_brand || '科技漫游Gavin.MindIO',
      poster_issue_seq: Number(cfg.poster_issue_seq) > 0 ? Number(cfg.poster_issue_seq) : 1,
      poster_icloud_enabled: cfg.poster_icloud_enabled !== undefined ? Boolean(cfg.poster_icloud_enabled) : icloudAvailable,
      poster_icloud_dir: cfg.poster_icloud_dir || path.join(defaultIcloudRoot, '科技漫游-每日观点海报'),
      poster_icloud_available: icloudAvailable,
      enabled_sources: cfg.enabled_sources || {
        cn_hot: true,
        hn: true,
        reddit: true,
        news_rss: true,
        x: true,
      },
      custom_rss_feeds: Array.isArray(cfg.custom_rss_feeds) ? cfg.custom_rss_feeds : [],
      last_sync_at: cfg.last_sync_at || null,
      last_balance: cfg.last_balance ?? null,
      last_balance_at: cfg.last_balance_at || null,
      run_log: Array.isArray(cfg.run_log) ? cfg.run_log : [],
    };
  }

  saveConfig(patch) {
    const cur = this.getConfig();
    const next = { ...cur };
    delete next.poster_icloud_available;
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) next[k] = v;
    }
    fs.writeFileSync(this.configPath, JSON.stringify(next, null, 2), { mode: 0o600 });
    return next;
  }

  log(msg) {
    const cfg = this.getConfig();
    const stamp = nowIso().slice(5, 16);
    const run_log = [...cfg.run_log, `${stamp} ${msg}`].slice(-40);
    this.saveConfig({ run_log });
  }

  getPublicSettings() {
    const cfg = this.getConfig();
    const mask = (s) => (s ? `${s.slice(0, 4)}…${s.slice(-4)} (已配置)` : '');
    return {
      has_twitterapi_key: Boolean(cfg.twitterapi_key),
      twitterapi_key_masked: mask(cfg.twitterapi_key),
      has_deepseek_key: Boolean(cfg.deepseek_key),
      deepseek_key_masked: mask(cfg.deepseek_key),
      deepseek_base_url: cfg.deepseek_base_url,
      deepseek_model: cfg.deepseek_model,
      export_dir: cfg.export_dir,
      poster_brand: cfg.poster_brand,
      poster_issue_seq: cfg.poster_issue_seq,
      poster_icloud_enabled: cfg.poster_icloud_enabled,
      poster_icloud_dir: cfg.poster_icloud_dir,
      poster_icloud_available: cfg.poster_icloud_available,
      enabled_sources: cfg.enabled_sources,
      custom_rss_feeds: cfg.custom_rss_feeds,
      data_dir: this.dataDir,
      last_sync_at: cfg.last_sync_at,
      last_balance: cfg.last_balance,
      last_balance_usd: cfg.last_balance != null ? Math.round((cfg.last_balance / 100000) * 100) / 100 : null,
      run_log: cfg.run_log.slice(-12),
    };
  }

  savePosterImage({ day, author, issueNo, pngBase64, saveToIcloud, icloudDir, brand, incrementIssue = true }) {
    const cfg = this.getConfig();
    const cleanBase64 = String(pngBase64 || '').replace(/^data:image\/png;base64,/, '');
    if (!cleanBase64) throw new Error('海报图像数据为空');
    const buf = Buffer.from(cleanBase64, 'base64');
    if (buf.length < 100) throw new Error('海报图像数据异常');

    const safeDay = String(day || todayStr()).replace(/[^0-9-]/g, '');
    const safeIssue = String(issueNo || `NO.${String(cfg.poster_issue_seq).padStart(3, '0')}`).replace(/[^A-Za-z0-9._-]/g, '');
    const safeAuthor = String(author || 'opinion').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) || 'opinion';
    const filename = `${safeDay}-${safeIssue}-${safeAuthor}.png`;

    const localDir = path.join(cfg.export_dir, 'posters');
    fs.mkdirSync(localDir, { recursive: true });
    const localPath = path.join(localDir, filename);
    fs.writeFileSync(localPath, buf);

    let icloudPath = '';
    let icloudError = '';
    const useIcloud = saveToIcloud !== undefined ? Boolean(saveToIcloud) : cfg.poster_icloud_enabled;
    const targetIcloudDir = (icloudDir && String(icloudDir).trim()) || cfg.poster_icloud_dir;

    if (useIcloud && targetIcloudDir) {
      try {
        fs.mkdirSync(targetIcloudDir, { recursive: true });
        icloudPath = path.join(targetIcloudDir, filename);
        fs.writeFileSync(icloudPath, buf);
      } catch (err) {
        icloudError = err?.message || String(err);
      }
    }

    const patch = {
      poster_icloud_enabled: useIcloud,
    };
    if (brand && String(brand).trim()) patch.poster_brand = String(brand).trim();
    if (targetIcloudDir) patch.poster_icloud_dir = targetIcloudDir;
    if (incrementIssue) patch.poster_issue_seq = cfg.poster_issue_seq + 1;
    this.saveConfig(patch);

    this.log(`导出海报 ${filename}${icloudPath ? '（已同步 iCloud）' : ''}`);
    return {
      filename,
      local_path: localPath,
      icloud_path: icloudPath,
      icloud_error: icloudError,
      bytes: buf.length,
      settings: this.getPublicSettings(),
    };
  }

  /* ---------------- Days & Items ---------------- */

  listDays(limit = 30) {
    return this.db
      .prepare('SELECT day, fetched, opinions, signals_count, issues_count, ran_at, source FROM days WHERE opinions > 0 OR issues_count > 0 OR signals_count > 0 ORDER BY day DESC LIMIT ?')
      .all(limit);
  }

  getDayRow(day) {
    const r = this.db.prepare('SELECT * FROM days WHERE day = ?').get(day);
    if (!r) return null;
    return {
      day: r.day,
      fetched: Number(r.fetched) || 0,
      opinions: Number(r.opinions) || 0,
      signals_count: Number(r.signals_count) || 0,
      issues_count: Number(r.issues_count) || 0,
      points: safeJsonParse(r.points, []),
      issue_points: safeJsonParse(r.issue_points, []),
      topics: safeJsonParse(r.topics, []),
      ran_at: r.ran_at || '',
      cost_credits: Number(r.cost_credits) || 0,
      source: r.source || 'local',
    };
  }

  upsertDay({ day, fetched, opinions, signals_count, issues_count, points, issue_points, topics, ran_at, cost_credits, source }) {
    const existing = this.db.prepare('SELECT * FROM days WHERE day = ?').get(day);
    const nextFetched = fetched ?? (existing ? existing.fetched : 0);
    const nextOpinions = opinions ?? (existing ? existing.opinions : 0);
    const nextSignals = signals_count ?? (existing ? existing.signals_count : 0);
    const nextIssues = issues_count ?? (existing ? existing.issues_count : 0);
    const nextPoints = points !== undefined ? JSON.stringify(points) : (existing ? existing.points : '[]');
    const nextIssuePoints = issue_points !== undefined ? JSON.stringify(issue_points) : (existing ? existing.issue_points : '[]');
    const nextTopics = topics !== undefined ? JSON.stringify(topics) : (existing ? existing.topics : '[]');
    const nextRanAt = ran_at || (existing ? existing.ran_at : nowIso());
    const nextCost = cost_credits !== undefined ? cost_credits : (existing ? existing.cost_credits : 0);
    const nextSource = source || (existing ? existing.source : 'local');
    this.db.prepare(`
      INSERT INTO days (day, fetched, opinions, signals_count, issues_count, points, issue_points, topics, ran_at, cost_credits, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(day) DO UPDATE SET
        fetched = excluded.fetched,
        opinions = excluded.opinions,
        signals_count = excluded.signals_count,
        issues_count = excluded.issues_count,
        points = excluded.points,
        issue_points = excluded.issue_points,
        topics = excluded.topics,
        ran_at = excluded.ran_at,
        cost_credits = excluded.cost_credits,
        source = excluded.source
    `).run(day, nextFetched, nextOpinions, nextSignals, nextIssues, nextPoints, nextIssuePoints, nextTopics, nextRanAt, nextCost, nextSource);
  }

  hydrateItem(r) {
    if (!r) return null;
    return {
      id: Number(r.id),
      tid: r.tid,
      day: r.day,
      lane: r.lane,
      grp: r.grp,
      grp_label: GROUPS[r.grp] || '',
      author: r.author,
      author_name: r.author_name || r.author,
      followers: Number(r.followers) || 0,
      url: r.url,
      text_en: r.text_en || '',
      lang: r.lang || '',
      posted_at: r.posted_at || null,
      posted_label: r.posted_label || '',
      likes: Number(r.likes) || 0,
      replies: Number(r.replies) || 0,
      quotes: Number(r.quotes) || 0,
      rts: Number(r.rts) || 0,
      views: Number(r.views) || 0,
      burst: Number(r.burst) || 1,
      score: Number(r.score) || 0,
      heat: Number(r.heat) || 0,
      stage: Number(r.stage) || 0,
      topic: r.topic || '',
      claim_zh: r.claim_zh || '',
      text_zh: r.text_zh || '',
      pro_zh: r.pro_zh || '',
      con_zh: r.con_zh || '',
      pro_pct: Number(r.pro_pct ?? 50),
      angles: safeJsonParse(r.angles, []),
      quote_line: r.quote_line || '',
      crux: r.crux || '',
      crux_json: safeJsonParse(r.crux_json, {}),
      replies_count_cached: safeJsonParse(r.replies_json, []).length,
      saved: Number(r.saved) || 0,
      hidden: Number(r.hidden) || 0,
      source: r.source || 'local',
      updated: r.updated || '',
    };
  }

  getItemsByDay(day, { includeHidden = true, minStage = 2, limit = 120 } = {}) {
    const hidSql = includeHidden ? '' : 'AND hidden = 0';
    const rows = this.db
      .prepare(`SELECT * FROM items WHERE day = ? AND stage >= ? ${hidSql} ORDER BY hidden ASC, score DESC, heat DESC LIMIT ?`)
      .all(day, minStage, limit);
    return rows.map((r) => this.hydrateItem(r));
  }

  getPendingCounts(day) {
    const r0 = this.db.prepare('SELECT COUNT(*) AS n FROM items WHERE day = ? AND stage = 0 AND replies >= 60 AND LENGTH(text_en) >= 30').get(day);
    const r2 = this.db.prepare('SELECT COUNT(*) AS n FROM items WHERE day = ? AND stage = 2').get(day);
    const r3 = this.db.prepare('SELECT COUNT(*) AS n FROM items WHERE day = ? AND stage = 3').get(day);
    return {
      raw_pending: Number(r0?.n || 0),
      deep_pending: Number(r2?.n || 0),
      deep_done: Number(r3?.n || 0),
    };
  }

  getItemById(id) {
    const r = this.db.prepare('SELECT * FROM items WHERE id = ?').get(Number(id));
    return this.hydrateItem(r);
  }

  searchItems(query, days = 30, limit = 30) {
    const since = dayMinus(days);
    const like = `%${query}%`;
    const rows = this.db
      .prepare(`
        SELECT * FROM items
        WHERE stage >= 2 AND hidden = 0 AND day >= ?
          AND (claim_zh LIKE ? OR text_zh LIKE ? OR text_en LIKE ? OR topic LIKE ? OR author LIKE ? OR author_name LIKE ? OR crux LIKE ?)
        ORDER BY day DESC, score DESC
        LIMIT ?
      `)
      .all(since, like, like, like, like, like, like, like, limit);
    return rows.map((r) => this.hydrateItem(r));
  }

  upsertSyncedItem(item) {
    const existing = this.db.prepare('SELECT id, angles, quote_line, saved, hidden, replies_json FROM items WHERE tid = ?').get(item.tid);
    const now = nowIso();
    if (existing) {
      this.db.prepare(`
        UPDATE items SET
          day = ?, lane = ?, grp = CASE WHEN ? != '' THEN ? ELSE grp END,
          author = ?, author_name = ?, url = ?, text_en = ?, posted_label = ?,
          likes = ?, replies = ?, quotes = ?, burst = ?, score = ?, heat = ?,
          stage = MAX(stage, ?), topic = ?, claim_zh = ?, text_zh = ?,
          pro_zh = CASE WHEN ? != '' THEN ? ELSE pro_zh END,
          con_zh = CASE WHEN ? != '' THEN ? ELSE con_zh END,
          pro_pct = ?, crux = ?, crux_json = ?, source = 'live_sync', updated = ?
        WHERE id = ?
      `).run(
        item.day, item.lane, item.grp || '', item.grp || '',
        item.author, item.author_name, item.url, item.text_en, item.posted_label || '',
        item.likes, item.replies, item.quotes, item.burst, item.score, item.heat,
        item.stage, item.topic, item.claim_zh, item.text_zh,
        item.pro_zh || '', item.pro_zh || '',
        item.con_zh || '', item.con_zh || '',
        item.pro_pct, item.crux || '', JSON.stringify(item.crux_json || {}), now,
        existing.id
      );
      return Number(existing.id);
    }
    const res = this.db.prepare(`
      INSERT INTO items (
        tid, day, lane, grp, author, author_name, followers, url, text_en, lang,
        posted_at, posted_label, likes, replies, quotes, rts, views, burst, score, heat,
        stage, topic, claim_zh, text_zh, pro_zh, con_zh, pro_pct, angles, quote_line,
        crux, crux_json, source, updated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live_sync', ?)
    `).run(
      item.tid, item.day, item.lane || 'list', item.grp || '', item.author || '', item.author_name || '',
      item.followers || 0, item.url || '', item.text_en || '', item.lang || '',
      item.posted_at || null, item.posted_label || '', item.likes || 0, item.replies || 0,
      item.quotes || 0, item.rts || 0, item.views || 0, item.burst || 1, item.score || 0, item.heat || 0,
      item.stage || 3, item.topic || '', item.claim_zh || '', item.text_zh || '',
      item.pro_zh || '', item.con_zh || '', item.pro_pct ?? 50,
      JSON.stringify(item.angles || []), item.quote_line || '',
      item.crux || '', JSON.stringify(item.crux_json || {}), now
    );
    return Number(res.lastInsertRowid);
  }

  upsertTweet(tw, lane, grp, day) {
    if (!tw || !tw.id || tw.retweeted_tweet) return null;
    const a = tw.author && typeof tw.author === 'object' ? tw.author : {};
    const tid = String(tw.id);
    const likes = Number(tw.likeCount || 0);
    const replies = Number(tw.replyCount || 0);
    const quotes = Number(tw.quoteCount || 0);
    const rts = Number(tw.retweetCount || 0);
    const views = Number(tw.viewCount || 0);
    const followers = Number(a.followers || 0);
    const handle = String(a.userName || '');
    const authorName = String(a.name || handle).slice(0, 190);
    const now = nowIso();

    const existing = this.db.prepare('SELECT id FROM items WHERE tid = ?').get(tid);
    if (existing) {
      this.db.prepare(
        'UPDATE items SET likes=?, replies=?, quotes=?, rts=?, views=?, followers=?, updated=? WHERE id=?'
      ).run(likes, replies, quotes, rts, views, followers, now, existing.id);
      return Number(existing.id);
    }

    let postedAt = null;
    if (tw.createdAt) {
      const d = new Date(tw.createdAt);
      if (!Number.isNaN(d.getTime())) {
        postedAt = d.toISOString().replace('T', ' ').slice(0, 19);
      }
    }
    const url = tw.url || `https://x.com/${handle}/status/${tid}`;
    const res = this.db.prepare(`
      INSERT INTO items (
        tid, day, lane, grp, author, author_name, followers, url, text_en, lang,
        posted_at, likes, replies, quotes, rts, views, source, updated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'local', ?)
    `).run(
      tid, day, lane, grp || '', handle, authorName, followers, url,
      String(tw.text || ''), String(tw.lang || '').slice(0, 8), postedAt,
      likes, replies, quotes, rts, views, now
    );

    if (lane === 'list' && handle && followers > 0) {
      this.db.prepare(
        'UPDATE accounts SET followers = ?, name = ? WHERE LOWER(handle) = LOWER(?)'
      ).run(followers, authorName, handle);
    }
    return Number(res.lastInsertRowid);
  }

  /* ---------------- Accounts ---------------- */

  getAccounts(activeOnly = false) {
    const where = activeOnly ? 'WHERE active = 1' : '';
    const rows = this.db
      .prepare(`SELECT * FROM accounts ${where} ORDER BY grp, followers DESC, handle`)
      .all();
    const hits = this.getHits30d();
    return rows.map((r) => {
      const localHits = hits[r.handle.toLowerCase()] || 0;
      return {
        id: Number(r.id),
        handle: r.handle,
        name: r.name || r.handle,
        grp: r.grp,
        grp_label: GROUPS[r.grp] || r.grp,
        followers: Number(r.followers) || 0,
        followers_fmt: r.followers ? formatCount(r.followers) : '',
        active: Number(r.active) || 1,
        hits: Math.max(localHits, Number(r.live_hits) || 0),
        added: r.added || '',
      };
    });
  }

  getHits30d() {
    const since = dayMinus(30);
    const rows = this.db
      .prepare('SELECT LOWER(author) AS a, COUNT(*) AS n FROM items WHERE stage >= 2 AND day >= ? GROUP BY LOWER(author)')
      .all(since);
    const map = {};
    for (const r of rows) map[r.a] = Number(r.n);
    return map;
  }

  getSuggestedAccounts() {
    const since = dayMinus(7);
    const rows = this.db.prepare(`
      SELECT i.author, MAX(i.author_name) AS name, MAX(i.followers) AS followers, COUNT(*) AS n
      FROM items i
      LEFT JOIN accounts a ON LOWER(a.handle) = LOWER(i.author)
      WHERE a.id IS NULL AND i.stage >= 2 AND i.day >= ?
      GROUP BY LOWER(i.author)
      HAVING n >= 3
      ORDER BY n DESC
      LIMIT 12
    `).all(since);
    return rows.map((r) => ({
      author: r.author,
      name: r.name || r.author,
      followers: Number(r.followers) || 0,
      followers_fmt: r.followers ? formatCount(r.followers) : '',
      n: Number(r.n),
    }));
  }

  addAccounts(rawHandles, grp = 'tech') {
    const group = GROUPS[grp] ? grp : 'tech';
    const regex = /(?:x\.com\/|twitter\.com\/|@)?([A-Za-z0-9_]{1,15})/g;
    const stop = new Set(['x', 'com', 'twitter', 'https', 'http', 'www', 'status']);
    const seen = new Set();
    let added = 0;
    const now = nowIso();
    const stmt = this.db.prepare('INSERT OR IGNORE INTO accounts (handle, grp, added) VALUES (?, ?, ?)');
    let m;
    while ((m = regex.exec(String(rawHandles || ''))) !== null) {
      const h = m[1];
      const low = h.toLowerCase();
      if (stop.has(low) || seen.has(low)) continue;
      seen.add(low);
      const res = stmt.run(h, group, now);
      if (res.changes > 0) added++;
    }
    return added;
  }

  upsertSyncedAccount({ handle, name, grp, followers, live_hits }) {
    const group = GROUPS[grp] ? grp : 'tech';
    const existing = this.db.prepare('SELECT id FROM accounts WHERE LOWER(handle) = LOWER(?)').get(handle);
    if (existing) {
      this.db.prepare(`
        UPDATE accounts SET
          name = CASE WHEN ? != '' THEN ? ELSE name END,
          grp = ?,
          followers = CASE WHEN ? > 0 THEN ? ELSE followers END,
          live_hits = MAX(live_hits, ?)
        WHERE id = ?
      `).run(name || '', name || '', group, followers || 0, followers || 0, live_hits || 0, existing.id);
      return;
    }
    this.db.prepare(
      'INSERT OR IGNORE INTO accounts (handle, name, grp, followers, live_hits, added) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(handle, name || handle, group, followers || 0, live_hits || 0, nowIso());
  }

  moveAccount(id, grp) {
    const group = GROUPS[grp] ? grp : 'tech';
    this.db.prepare('UPDATE accounts SET grp = ? WHERE id = ?').run(group, Number(id));
  }

  removeAccount(id) {
    this.db.prepare('DELETE FROM accounts WHERE id = ?').run(Number(id));
  }

  /* ---------------- Creator Actions & Vault ---------------- */

  toggleHide(id, hidden) {
    this.db.prepare('UPDATE items SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, Number(id));
  }

  saveCreatorNote(itemId, kind, customNote = '') {
    const item = this.getItemById(itemId);
    if (!item) throw new Error('找不到该观点条目');
    if (kind !== 'topic' && kind !== 'memo') throw new Error('不支持的类型');

    const cj = item.crux_json || {};
    const proLines = (cj.pro || []).map((p) => `  - **${p.k}**：${p.t}`).join('\n');
    const conLines = (cj.con || []).map((p) => `  - **${p.k}**：${p.t}`).join('\n');
    const anglesLines = (item.angles || []).map((a) => `- ${a}`).join('\n');

    const title = (item.claim_zh || item.text_en).slice(0, 48);
    const sections = [
      `# ${title}`,
      '',
      `- 日期：${item.day}`,
      `- 作者：${item.author_name} (@${item.author})`,
      `- 争议度：${item.score}（支持约 ${item.pro_pct}% / 反对约 ${100 - item.pro_pct}%）`,
      item.topic ? `- 话题：${item.topic}` : null,
      `- 原帖：${item.url}`,
      '',
      '## 原文与译文',
      '',
      `> ${item.text_en}`,
      item.text_zh && item.text_zh !== item.text_en ? `\n中文：${item.text_zh}` : null,
      '',
      item.crux ? `## 争议焦点\n\n**${item.crux}**\n` : null,
      proLines ? `### 支持方核心论点\n${proLines}\n` : (item.pro_zh ? `### 支持方\n${item.pro_zh}\n` : null),
      conLines ? `### 反对方核心论点\n${conLines}\n` : (item.con_zh ? `### 反对方\n${item.con_zh}\n` : null),
      anglesLines ? `## 切入角度\n\n${anglesLines}\n` : null,
      item.quote_line ? `## 语录卡金句\n\n「${item.quote_line}」\n` : null,
      customNote ? `## 我的笔记\n\n${customNote}\n` : null,
      kind === 'memo' ? '\n#锋面\n' : '\n#锋面 #选题\n',
    ].filter((x) => x !== null).join('\n');

    const cfg = this.getConfig();
    const sub = kind === 'topic' ? 'topics' : 'memos';
    const outDir = path.join(cfg.export_dir, sub);
    fs.mkdirSync(outDir, { recursive: true });
    const safeAuthor = (item.author || 'unknown').replace(/[^A-Za-z0-9_-]/g, '');
    const fileName = `${item.day}_${safeAuthor}_${item.id}.md`;
    const mdPath = path.join(outDir, fileName);
    fs.writeFileSync(mdPath, sections, 'utf8');

    const bit = kind === 'topic' ? 1 : 2;
    this.db.prepare('UPDATE items SET saved = saved | ? WHERE id = ?').run(bit, item.id);

    const existing = this.db.prepare('SELECT id FROM saved_notes WHERE item_id = ? AND kind = ?').get(item.id, kind);
    const now = nowIso();
    if (existing) {
      this.db.prepare('UPDATE saved_notes SET title=?, content=?, md_path=?, created_at=? WHERE id=?')
        .run(title, sections, mdPath, now, existing.id);
      return { id: Number(existing.id), kind, title, md_path: mdPath, saved: item.saved | bit };
    }

    const res = this.db.prepare(`
      INSERT INTO saved_notes (item_id, kind, day, author, score, title, content, url, md_path, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(item.id, kind, item.day, item.author, item.score, title, sections, item.url, mdPath, now);
    return { id: Number(res.lastInsertRowid), kind, title, md_path: mdPath, saved: item.saved | bit };
  }

  listCreatorNotes(kind = '', limit = 50) {
    if (kind === 'topic' || kind === 'memo') {
      return this.db
        .prepare('SELECT * FROM saved_notes WHERE kind = ? ORDER BY created_at DESC LIMIT ?')
        .all(kind, limit);
    }
    return this.db
      .prepare('SELECT * FROM saved_notes ORDER BY created_at DESC LIMIT ?')
      .all(limit);
  }

  deleteCreatorNote(noteId) {
    const row = this.db.prepare('SELECT * FROM saved_notes WHERE id = ?').get(Number(noteId));
    if (!row) return false;
    this.db.prepare('DELETE FROM saved_notes WHERE id = ?').run(Number(noteId));
    if (row.item_id) {
      const bit = row.kind === 'topic' ? 1 : 2;
      this.db.prepare('UPDATE items SET saved = saved & ? WHERE id = ?').run(~bit, row.item_id);
    }
    if (row.issue_id) {
      const bit = row.kind === 'topic' ? 1 : 2;
      this.db.prepare('UPDATE issues SET saved = saved & ? WHERE id = ?').run(~bit, row.issue_id);
    }
    if (row.md_path && fs.existsSync(row.md_path)) {
      try { fs.unlinkSync(row.md_path); } catch { /* ignore */ }
    }
    return true;
  }

  getVaultCounts() {
    const t = this.db.prepare("SELECT COUNT(*) AS n FROM saved_notes WHERE kind = 'topic'").get();
    const m = this.db.prepare("SELECT COUNT(*) AS n FROM saved_notes WHERE kind = 'memo'").get();
    return { topics: Number(t?.n || 0), memos: Number(m?.n || 0) };
  }

  /* ---------------- Multi-Source Raw Signals ---------------- */

  upsertSignal(sig, day = todayStr()) {
    const now = nowIso();
    const existing = this.db.prepare('SELECT id FROM raw_signals WHERE sig_id = ?').get(sig.sig_id);
    const commentsJson = JSON.stringify(Array.isArray(sig.comments_sample) ? sig.comments_sample : []);
    if (existing) {
      this.db.prepare(`
        UPDATE raw_signals SET
          heat_raw = MAX(heat_raw, ?),
          heat_norm = MAX(heat_norm, ?),
          comments_count = MAX(comments_count, ?),
          controversy_hint = MAX(controversy_hint, ?),
          comments_sample = CASE WHEN ? != '[]' THEN ? ELSE comments_sample END
        WHERE id = ?
      `).run(
        Number(sig.heat_raw || 0),
        Number(sig.heat_norm || 50),
        Number(sig.comments_count || 0),
        Number(sig.controversy_hint || 50),
        commentsJson,
        commentsJson,
        existing.id
      );
      return Number(existing.id);
    }
    const res = this.db.prepare(`
      INSERT INTO raw_signals (
        sig_id, day, platform, source_name, lang, title, summary, url, author,
        heat_raw, heat_norm, comments_count, controversy_hint, comments_sample,
        published_at, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      String(sig.sig_id),
      day,
      String(sig.platform || 'news'),
      String(sig.source_name || ''),
      String(sig.lang || ''),
      String(sig.title || '').slice(0, 300),
      String(sig.summary || '').slice(0, 600),
      String(sig.url || ''),
      String(sig.author || ''),
      Number(sig.heat_raw || 0),
      Number(sig.heat_norm || 50),
      Number(sig.comments_count || 0),
      Number(sig.controversy_hint || 50),
      commentsJson,
      String(sig.published_at || ''),
      now
    );
    return Number(res.lastInsertRowid);
  }

  hydrateSignal(r) {
    if (!r) return null;
    return {
      id: Number(r.id),
      sig_id: r.sig_id,
      day: r.day,
      platform: r.platform,
      platform_label: PLATFORM_LABELS[r.platform] || r.platform,
      source_name: r.source_name || '',
      lang: r.lang || '',
      title: r.title || '',
      summary: r.summary || '',
      url: r.url || '',
      author: r.author || '',
      heat_raw: Number(r.heat_raw || 0),
      heat_norm: Number(r.heat_norm || 50),
      comments_count: Number(r.comments_count || 0),
      controversy_hint: Number(r.controversy_hint || 50),
      comments_sample: safeJsonParse(r.comments_sample, []),
      published_at: r.published_at || '',
      status: Number(r.status || 0),
      issue_id: r.issue_id ? Number(r.issue_id) : null,
    };
  }

  getSignalsByDay(day, { status = null, limit = 100 } = {}) {
    const conds = ['day = ?'];
    const params = [day];
    if (status !== null && status !== undefined) {
      conds.push('status = ?');
      params.push(Number(status));
    }
    params.push(limit);
    const rows = this.db.prepare(`
      SELECT * FROM raw_signals
      WHERE ${conds.join(' AND ')}
      ORDER BY (controversy_hint * 0.6 + heat_norm * 0.4) DESC, id ASC
      LIMIT ?
    `).all(...params);
    return rows.map((r) => this.hydrateSignal(r));
  }

  getSignalCounts(day) {
    const row = this.db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 0 THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) AS clustered
      FROM raw_signals WHERE day = ?
    `).get(day);
    return {
      signals_total: Number(row?.total || 0),
      signals_pending: Number(row?.pending || 0),
      signals_clustered: Number(row?.clustered || 0),
    };
  }

  /* ---------------- Aggregated Debate Issues (Opinion Front 2.0) ---------------- */

  hydrateIssue(r) {
    if (!r) return null;
    const platforms = safeJsonParse(r.platforms_json, []);
    const proCase = safeJsonParse(r.pro_case_json, {});
    const conCase = safeJsonParse(r.con_case_json, {});
    const crossExam = safeJsonParse(r.cross_exam_json, []);
    const creatorKit = safeJsonParse(r.creator_kit_json, {});
    const sources = safeJsonParse(r.sources_json, []);
    return {
      id: Number(r.id),
      issue_key: r.issue_key,
      day: r.day,
      title: r.title || '',
      hook: r.hook || '',
      category: r.category || 'tech',
      category_label: ISSUE_CATEGORIES[r.category] || '热点议题',
      controversy_score: Number(r.controversy_score || 0),
      heat_score: Number(r.heat_score || 0),
      pro_pct: Number(r.pro_pct ?? 50),
      platforms: Array.isArray(platforms) ? platforms : [],
      background: r.background || '',
      debate_motion: r.debate_motion || '',
      pro_case: {
        stance: proCase.stance || '',
        arguments: Array.isArray(proCase.arguments) ? proCase.arguments : [],
        voices: Array.isArray(proCase.voices) ? proCase.voices : [],
      },
      con_case: {
        stance: conCase.stance || '',
        arguments: Array.isArray(conCase.arguments) ? conCase.arguments : [],
        voices: Array.isArray(conCase.voices) ? conCase.voices : [],
      },
      cross_exam: Array.isArray(crossExam) ? crossExam : [],
      third_view: r.third_view || '',
      creator_kit: {
        angles: Array.isArray(creatorKit.angles) ? creatorKit.angles : [],
        quote: creatorKit.quote || '',
        opening_script: creatorKit.opening_script || '',
      },
      sources: Array.isArray(sources) ? sources : [],
      saved: Number(r.saved || 0),
      hidden: Number(r.hidden || 0),
      created_at: r.created_at || '',
      updated_at: r.updated_at || '',
    };
  }

  upsertIssue(issue, day = todayStr()) {
    const now = nowIso();
    const issueKey = String(issue.issue_key || `${day}_${String(issue.title || '').slice(0, 32)}`);
    const cat = ISSUE_CATEGORIES[issue.category] ? issue.category : 'tech';
    const existing = this.db.prepare('SELECT id FROM issues WHERE issue_key = ?').get(issueKey);

    const platformsJson = JSON.stringify(Array.isArray(issue.platforms) ? issue.platforms : []);
    const proCaseJson = JSON.stringify(issue.pro_case || {});
    const conCaseJson = JSON.stringify(issue.con_case || {});
    const crossExamJson = JSON.stringify(Array.isArray(issue.cross_exam) ? issue.cross_exam : []);
    const creatorKitJson = JSON.stringify(issue.creator_kit || {});
    const sourcesJson = JSON.stringify(Array.isArray(issue.sources) ? issue.sources : []);

    const controversyScore = Math.max(0, Math.min(99, Math.round(Number(issue.controversy_score || 70))));
    const heatScore = Math.max(0, Math.min(99, Math.round(Number(issue.heat_score || 70))));
    const proPct = Math.max(5, Math.min(95, Math.round(Number(issue.pro_pct ?? 50))));

    if (existing) {
      this.db.prepare(`
        UPDATE issues SET
          title = ?, hook = ?, category = ?, controversy_score = ?, heat_score = ?, pro_pct = ?,
          platforms_json = ?, background = ?, debate_motion = ?, pro_case_json = ?, con_case_json = ?,
          cross_exam_json = ?, third_view = ?, creator_kit_json = ?, sources_json = ?, updated_at = ?
        WHERE id = ?
      `).run(
        String(issue.title || '').slice(0, 160),
        String(issue.hook || '').slice(0, 360),
        cat,
        controversyScore,
        heatScore,
        proPct,
        platformsJson,
        String(issue.background || ''),
        String(issue.debate_motion || '').slice(0, 200),
        proCaseJson,
        conCaseJson,
        crossExamJson,
        String(issue.third_view || ''),
        creatorKitJson,
        sourcesJson,
        now,
        existing.id
      );
      return Number(existing.id);
    }

    const res = this.db.prepare(`
      INSERT INTO issues (
        issue_key, day, title, hook, category, controversy_score, heat_score, pro_pct,
        platforms_json, background, debate_motion, pro_case_json, con_case_json,
        cross_exam_json, third_view, creator_kit_json, sources_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      issueKey,
      day,
      String(issue.title || '').slice(0, 160),
      String(issue.hook || '').slice(0, 360),
      cat,
      controversyScore,
      heatScore,
      proPct,
      platformsJson,
      String(issue.background || ''),
      String(issue.debate_motion || '').slice(0, 200),
      proCaseJson,
      conCaseJson,
      crossExamJson,
      String(issue.third_view || ''),
      creatorKitJson,
      sourcesJson,
      now,
      now
    );
    return Number(res.lastInsertRowid);
  }

  getIssuesByDay(day, { includeHidden = true, category = '', limit = 40 } = {}) {
    const conds = ['day = ?'];
    const params = [day];
    if (!includeHidden) conds.push('hidden = 0');
    if (category) {
      conds.push('category = ?');
      params.push(category);
    }
    params.push(limit);
    const rows = this.db.prepare(`
      SELECT * FROM issues
      WHERE ${conds.join(' AND ')}
      ORDER BY controversy_score DESC, heat_score DESC, id ASC
      LIMIT ?
    `).all(...params);
    return rows.map((r) => this.hydrateIssue(r));
  }

  getIssueById(id) {
    const r = this.db.prepare('SELECT * FROM issues WHERE id = ?').get(Number(id));
    return this.hydrateIssue(r);
  }

  toggleHideIssue(id, hidden) {
    this.db.prepare('UPDATE issues SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, Number(id));
  }

  searchIssues(query, days = 30, limit = 25) {
    const since = dayMinus(days);
    const q = `%${String(query || '').trim()}%`;
    const rows = this.db.prepare(`
      SELECT * FROM issues
      WHERE day >= ? AND hidden = 0
        AND (title LIKE ? OR hook LIKE ? OR debate_motion LIKE ? OR background LIKE ? OR third_view LIKE ?)
      ORDER BY controversy_score DESC, day DESC
      LIMIT ?
    `).all(since, q, q, q, q, q, limit);
    return rows.map((r) => this.hydrateIssue(r));
  }

  saveIssueNote(issueId, kind, customNote = '') {
    const issue = this.getIssueById(issueId);
    if (!issue) throw new Error('找不到该争议议题');
    if (kind !== 'topic' && kind !== 'memo') throw new Error('不支持的类型');

    const fmtArgs = (arr) =>
      (arr || [])
        .map((a, idx) =>
          `${idx + 1}. **${a.point || ''}**：${a.reasoning || ''}` +
          (a.premise ? `\n   - *隐含前提*：${a.premise}` : '')
        )
        .join('\n');

    const fmtVoices = (arr) =>
      (arr || [])
        .map((v) => `- [${v.platform || '全网'}] ${v.author || '热评'}：「${v.quote || v.text || ''}」${v.url ? ` ([原链](${v.url}))` : ''}`)
        .join('\n');

    const fmtCross = (arr) =>
      (arr || [])
        .map((r, idx) => [
          `### 交锋回合 ${idx + 1}：${r.round_title || ''}`,
          `- **犀利质询**：${r.challenge || ''}`,
          `- **正面反击**：${r.rebuttal || ''}`,
        ].join('\n'))
        .join('\n\n');

    const fmtSources = (arr) =>
      (arr || [])
        .map((s) => `- [${s.platform || '信源'}] ${s.title || s.source_name || ''} ${s.url ? `(${s.url})` : ''}`)
        .join('\n');

    const sections = [
      `# ${issue.title}`,
      '',
      `> ${issue.hook}`,
      '',
      `- 日期：${issue.day}`,
      `- 分类：${issue.category_label}`,
      `- 争议度：${issue.controversy_score} ｜ 全网热度：${issue.heat_score} ｜ 立场分布：正方 ${issue.pro_pct}% / 反方 ${100 - issue.pro_pct}%`,
      issue.platforms.length ? `- 覆盖平台：${issue.platforms.join(' / ')}` : null,
      '',
      '## 核心辩题',
      '',
      `**${issue.debate_motion}**`,
      '',
      '## 事件脉络',
      '',
      issue.background,
      '',
      '## 正方完整立论',
      '',
      issue.pro_case.stance ? `**核心立场**：${issue.pro_case.stance}\n` : null,
      fmtArgs(issue.pro_case.arguments),
      issue.pro_case.voices?.length ? `\n### 正方代表原声\n${fmtVoices(issue.pro_case.voices)}` : null,
      '',
      '## 反方完整立论',
      '',
      issue.con_case.stance ? `**核心立场**：${issue.con_case.stance}\n` : null,
      fmtArgs(issue.con_case.arguments),
      issue.con_case.voices?.length ? `\n### 反方代表原声\n${fmtVoices(issue.con_case.voices)}` : null,
      '',
      issue.cross_exam.length ? `## 回合式互相质询\n\n${fmtCross(issue.cross_exam)}\n` : null,
      issue.third_view ? `## 第三视角 / 破局洞察\n\n${issue.third_view}\n` : null,
      issue.creator_kit.opening_script ? `## 创作者开场白参考\n\n> ${issue.creator_kit.opening_script}\n` : null,
      issue.creator_kit.angles?.length ? `## 切入角度\n\n${issue.creator_kit.angles.map((a) => `- ${a}`).join('\n')}\n` : null,
      issue.creator_kit.quote ? `## 语录金句\n\n「${issue.creator_kit.quote}」\n` : null,
      issue.sources.length ? `## 关联原始信源\n\n${fmtSources(issue.sources)}\n` : null,
      customNote ? `## 我的笔记\n\n${customNote}\n` : null,
      kind === 'memo' ? '\n#锋面 #全网争议\n' : '\n#锋面 #全网争议 #选题\n',
    ].filter((x) => x !== null).join('\n');

    const cfg = this.getConfig();
    const sub = kind === 'topic' ? 'topics' : 'memos';
    const outDir = path.join(cfg.export_dir, sub);
    fs.mkdirSync(outDir, { recursive: true });
    const fileName = `${issue.day}_issue_${issue.id}.md`;
    const mdPath = path.join(outDir, fileName);
    fs.writeFileSync(mdPath, sections, 'utf8');

    const bit = kind === 'topic' ? 1 : 2;
    this.db.prepare('UPDATE issues SET saved = saved | ? WHERE id = ?').run(bit, issue.id);

    const existing = this.db.prepare('SELECT id FROM saved_notes WHERE issue_id = ? AND kind = ?').get(issue.id, kind);
    const now = nowIso();
    const authorLabel = issue.platforms.slice(0, 3).join('/') || '全网热议';
    const firstUrl = issue.sources[0]?.url || '';
    if (existing) {
      this.db.prepare('UPDATE saved_notes SET title=?, content=?, md_path=?, created_at=? WHERE id=?')
        .run(issue.title, sections, mdPath, now, existing.id);
      return { id: Number(existing.id), kind, title: issue.title, md_path: mdPath, saved: issue.saved | bit };
    }

    const res = this.db.prepare(`
      INSERT INTO saved_notes (issue_id, kind, day, author, score, title, content, url, md_path, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(issue.id, kind, issue.day, authorLabel, issue.controversy_score, issue.title, sections, firstUrl, mdPath, now);
    return { id: Number(res.lastInsertRowid), kind, title: issue.title, md_path: mdPath, saved: issue.saved | bit };
  }
}
