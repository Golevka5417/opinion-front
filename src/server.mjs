import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FrontDB, GROUPS, ISSUE_CATEGORIES, PLATFORM_LABELS, todayStr } from './db.mjs';
import {
  applyClassification,
  applyDeepRead,
  applyIssueDossiers,
  checkBalance,
  fetchMultiSourceSignals,
  fetchXCandidates,
  getPendingForAI,
  getPendingSignalsForAI,
  recomputeDigestMeta,
  runAutoIssuePipeline,
  runAutoLLM,
  syncFromLiveSite,
} from './pipeline.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const APP_URI = 'ui://opinion-front/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

function parseDataDirArg() {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--data_dir=')) return arg.slice('--data_dir='.length);
  }
  return process.env.OPINION_FRONT_DATA_DIR || path.join(PLUGIN_ROOT, 'data');
}

const db = new FrontDB(parseDataDirArg());

function readAppHtml() {
  const custom = process.env.OPINION_FRONT_APP_HTML;
  const htmlPath = custom && fs.existsSync(custom)
    ? custom
    : path.join(PLUGIN_ROOT, 'dist', 'app.html');
  if (!fs.existsSync(htmlPath)) {
    return '<!doctype html><html><body><p>UI bundle missing. Run npm run build:ui.</p></body></html>';
  }
  return fs.readFileSync(htmlPath, 'utf8');
}

function buildDayPayload(requestedDay = '', view = 'issues') {
  const daysList = db.listDays(30);
  const today = todayStr();
  let day = requestedDay && /^\d{4}-\d{2}-\d{2}$/.test(requestedDay)
    ? requestedDay
    : (daysList[0]?.day || today);

  const dayRow = db.getDayRow(day);
  const items = dayRow ? db.getItemsByDay(day, { includeHidden: true, minStage: 2, limit: 120 }) : [];
  const issues = db.getIssuesByDay(day, { includeHidden: true, limit: 40 });
  const pending = db.getPendingCounts(day);
  const signalCounts = db.getSignalCounts(day);
  const vaultCounts = db.getVaultCounts();
  const accountsCount = db.getAccounts(false).length;

  return {
    view,
    today,
    day,
    days: daysList.map((d) => d.day),
    dayRow,
    items,
    issues,
    pending,
    signalCounts,
    groups: GROUPS,
    issueCategories: ISSUE_CATEGORIES,
    platformLabels: PLATFORM_LABELS,
    vaultCounts,
    accountsCount,
    settings: db.getPublicSettings(),
  };
}

function summarizeDayForModel(payload) {
  const { day, dayRow, items, issues, pending, signalCounts } = payload;
  const visibleIssues = (issues || []).filter((i) => !i.hidden);
  const visibleItems = (items || []).filter((i) => !i.hidden);

  if (visibleIssues.length === 0 && visibleItems.length === 0) {
    return [
      `【锋面 2.0 · ${day}】本地暂无该日全网争议卷宗与 X 观点日报。`,
      signalCounts?.signals_pending > 0
        ? `已有 ${signalCounts.signals_pending} 条多源原始信号待聚类深读，可调用 get_pending_signals 梳理今日全网争议议题。`
        : '可以调用 fetch_multi_source 一键抓取全网多源热点（知乎/微博/B站/虎扑/HN/Reddit/主流新闻/X），或调用 sync_from_live_site 同步 X 观点日报。',
    ].join('\n');
  }

  const lines = [];
  if (visibleIssues.length > 0) {
    lines.push(
      `【锋面 2.0 · 全网争议榜 · ${day}】监测信号 ${signalCounts?.signals_total || dayRow?.signals_count || 0} 条 → 深度争议议题 ${visibleIssues.length} 份`
    );
    if (dayRow?.issue_points?.length) {
      lines.push('今日全网锋面速览：');
      dayRow.issue_points.forEach((p, idx) => lines.push(`${idx + 1}. ${p}`));
    }
    lines.push('\n全网争议议题 Top 8：');
    visibleIssues.slice(0, 8).forEach((iss, idx) => {
      lines.push(
        `${idx + 1}. [争议度 ${iss.controversy_score} · 热度 ${iss.heat_score} · ${iss.category_label}] ${iss.title}（${iss.platforms.join('/')}）` +
        (iss.debate_motion ? `｜辩题：${iss.debate_motion}` : '')
      );
    });
  }

  if (visibleItems.length > 0) {
    lines.push(
      `\n【X 观点流 · ${day}】抓取 ${dayRow?.fetched || 0} 条 → 观点 ${visibleItems.length} 条`
    );
    visibleItems.slice(0, 5).forEach((it, idx) => {
      lines.push(
        `${idx + 1}. [争议度 ${it.score} · ${it.topic || it.grp_label}] @${it.author}：「${it.claim_zh}」`
      );
    });
  } else if (pending?.raw_pending > 0) {
    lines.push(`\n（X 观点流还有 ${pending.raw_pending} 条待筛选原帖）`);
  }

  return lines.join('\n');
}

const APP_ONLY_META = { ui: { visibility: ['app'] } };

const TOOLS = [
  /* -------------------- Primary UI Entrypoint Tool -------------------- */
  {
    name: 'open_opinion_front',
    title: '锋面 2.0 · 全网争议与每日观点',
    description: '打开「锋面 2.0」(Opinion Front) 交互式界面，默认展示「全网争议榜」（跨平台热点事件与辩论交锋卷宗），同时支持一键切换「X 观点流」「关注名单」「选题/闪念库」与「引擎信源设置」。所有参数均为可选。',
    inputSchema: {
      type: 'object',
      properties: {
        day: { type: 'string', description: '指定日期 YYYY-MM-DD，留空默认最新一期' },
        view: {
          type: 'string',
          enum: ['issues', 'home', 'accounts', 'vault', 'settings'],
          description: '初始视图：issues（全网争议榜，默认）、home（X 观点流）、accounts（关注名单）、vault（选题/闪念库）、settings（设置）',
        },
      },
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: '锋面 2.0 · 全网争议' },
          { type: 'global', title: '锋面 2.0 · 全网争议' },
        ],
      },
    },
  },

  /* -------------------- Model-Callable Data & Pipeline Tools -------------------- */
  {
    name: 'fetch_multi_source',
    title: '采集全网多源热点与争议信号',
    description: '从免费公开信源（知乎热榜、微博热搜、B站热门、虎扑/豆瓣、Hacker News、Reddit、Google News 与主流媒体/自定义 RSS）并融合本地今日 X 数据，抓取过去 24 小时最热事件、新闻与高争议讨论。若已配置外部 LLM Key 且 run_llm=true 则自动完成聚类与辩论卷宗生成；否则入库供当前 Antigravity 模型零成本深度梳理。',
    inputSchema: {
      type: 'object',
      properties: {
        day: { type: 'string', description: '目标日期 YYYY-MM-DD，默认今天' },
        run_llm: { type: 'boolean', description: '若配置了外部 LLM Key，是否全自动聚类并生成辩论交锋卷宗（默认 false，交由当前对话模型处理）' },
        max_issues: { type: 'number', description: '自动生成时的最大议题数，默认 6' },
      },
    },
  },
  {
    name: 'get_daily_issues',
    title: '读取全网争议榜与辩论卷宗',
    description: '获取指定日期（默认最新一期）的全网高争议议题榜及完整「辩论交锋卷宗」（吸睛钩子、完整事件脉络、核心辩题、正反完整论证链、回合式互相质询、第三视角破局、创作者弹药库与多源原链）。',
    inputSchema: {
      type: 'object',
      properties: {
        day: { type: 'string', description: '日期 YYYY-MM-DD，留空默认最新一期' },
        category: { type: 'string', enum: ['', 'tech', 'biz', 'society', 'policy', 'life'], description: '按议题分类筛选' },
        limit: { type: 'number', description: '返回条数上限，默认 15' },
      },
    },
  },
  {
    name: 'get_pending_signals',
    title: '获取待聚类深读的多源热点信号',
    description: '读取本地已采集的多源原始信号（含平台、归一化热度、争议提示、摘要与真实热评样本），供当前 Antigravity 模型跨平台聚类、以争议度筛选，并撰写完整的「辩论交锋卷宗」。',
    inputSchema: {
      type: 'object',
      properties: {
        day: { type: 'string', description: '日期 YYYY-MM-DD，默认今天' },
        limit: { type: 'number', description: '返回条数上限，默认 75' },
        include_clustered: { type: 'boolean', description: '是否包含已聚类过的信号，默认 false' },
      },
    },
  },
  {
    name: 'submit_issue_dossiers',
    title: '写回全网争议辩论卷宗',
    description: '将当前模型聚类并深度撰写的「辩论交锋卷宗」及今日全网锋面速览写回本地 SQLite，立即在交互式「全网争议榜」面板展示。',
    inputSchema: {
      type: 'object',
      required: ['issues'],
      properties: {
        day: { type: 'string', description: '日期 YYYY-MM-DD，默认今天' },
        issues: {
          type: 'array',
          description: '完整辩论卷宗数组：[{title, hook, category, controversy_score, heat_score, pro_pct, signal_ids:[number], platforms:[string], background, debate_motion, pro_case:{stance, arguments:[{point,reasoning,premise}], voices:[{platform,author,quote,url}]}, con_case:{...}, cross_exam:[{round_title,challenge,rebuttal}], third_view, creator_kit:{opening_script, angles:[string], quote}}]',
          items: { type: 'object' },
        },
        issue_points: {
          type: 'array',
          description: '今日全网锋面速览（3句）',
          items: { type: 'string' },
        },
        signal_ids_processed: {
          type: 'array',
          description: '可选：本轮已审阅过（含被过滤掉）的所有原始信号 ID 列表',
          items: { type: 'number' },
        },
      },
    },
  },
  {
    name: 'get_daily_front',
    title: '读取锋面日报',
    description: '获取指定日期（默认最新一期）的锋面每日观点日报、今日要点、热议话题与完整观点详情（含争议焦点、正反论点、高赞回复、切入角度）。',
    inputSchema: {
      type: 'object',
      properties: {
        day: { type: 'string', description: '日期 YYYY-MM-DD，留空默认最新一期' },
        group: { type: 'string', enum: ['', 'tech', 'invest', 'biz', 'culture', 'zh'], description: '按分组筛选' },
        lane: { type: 'string', enum: ['', 'list', 'web'], description: '按来源筛选：list 名单 / web 全网' },
        limit: { type: 'number', description: '返回条数上限，默认 25' },
      },
    },
  },
  {
    name: 'search_opinions',
    title: '检索历史锋面观点',
    description: '在本地锋面归档中按关键词、话题或作者检索争议观点（默认最近 30 天）。',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: {
        query: { type: 'string', description: '关键词、话题名或 @handle' },
        days: { type: 'number', description: '检索最近多少天，默认 30' },
      },
    },
  },
  {
    name: 'sync_from_live_site',
    title: '同步现网锋面日报',
    description: '从 https://gavinmind.com/front/ 和 /front/accounts/ 同步最近几天的公开日报与关注名单到本地 SQLite，避免重复消耗 twitterapi.io 额度。',
    inputSchema: {
      type: 'object',
      properties: {
        days_count: { type: 'number', description: '同步最近几天，默认 4' },
        day: { type: 'string', description: '可选：只同步指定某天 YYYY-MM-DD' },
        include_accounts: { type: 'boolean', description: '是否同时同步关注名单，默认 true' },
      },
    },
  },
  {
    name: 'fetch_x_candidates',
    title: '从 X 抓取最新候选帖',
    description: '使用配置的 twitterapi.io Key 按双线规则（关注名单 + 全网观点信号词）抓取过去 24 小时 X 帖子并计算争议度。若已配置 DeepSeek Key 且 run_llm=true 则自动完成筛选与深读；否则进入待处理队列供 Antigravity 模型直接筛选与深读。',
    inputSchema: {
      type: 'object',
      properties: {
        day: { type: 'string', description: '目标日期 YYYY-MM-DD，默认今天' },
        lane: { type: 'string', enum: ['both', 'list', 'web'], description: '抓取线路，默认 both' },
        run_llm: { type: 'boolean', description: '若配置了 DeepSeek Key，是否自动执行 AI 筛选和深读（默认 false，交由当前对话模型处理）' },
      },
    },
  },
  {
    name: 'get_pending_for_ai',
    title: '获取待 AI 筛选/深读队列',
    description: '读取本地待处理的原帖（stage=0，用于观点筛选）或已筛出的观点（stage=2，自动附带从 twitterapi.io 抓回并缓存的前 30 条高赞回复，用于争议焦点深读），方便当前 Antigravity 模型直接分析而无需额外 LLM API Key。',
    inputSchema: {
      type: 'object',
      properties: {
        day: { type: 'string', description: '日期 YYYY-MM-DD，默认今天' },
        stage: { type: 'number', enum: [0, 2], description: '0=待筛观点，2=待深读争议焦点，默认 0' },
        limit: { type: 'number', description: '每批条数，默认 12' },
      },
    },
  },
  {
    name: 'submit_ai_analysis',
    title: '写回 AI 筛选/深读结果',
    description: '把当前模型完成的观点筛选（classify）、争议焦点深读（deep）或今日要点（digest）写回本地 SQLite 并更新日报。',
    inputSchema: {
      type: 'object',
      required: ['kind'],
      properties: {
        day: { type: 'string', description: '日期 YYYY-MM-DD，默认今天' },
        kind: { type: 'string', enum: ['classify', 'deep', 'digest'], description: '写回类型' },
        items: {
          type: 'array',
          description: 'classify: [{id, op, claim, zh, topic, grp}]; deep: [{id, crux, pro_pct, pro_points:[{k,t}], con_points:[{k,t}], pro_voice:{n,zh}|null, con_voice:{n,zh}|null, pro, con, angles:[string], quote}]',
          items: { type: 'object' },
        },
        points: {
          type: 'array',
          description: 'digest 时的 3 句今日要点',
          items: { type: 'string' },
        },
      },
    },
  },
  {
    name: 'manage_watchlist',
    title: '管理锋面关注名单',
    description: '查看、批量添加、移动分组或移出 X 关注名单，并查看近 30 天上榜次数及名单外 7 天上榜 ≥3 次的建议加入列表。',
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'move', 'remove'], description: '操作类型' },
        handles: { type: 'string', description: 'add 时传入，支持 @handle 或 x.com 链接，空格/换行分隔' },
        group: { type: 'string', enum: ['tech', 'invest', 'biz', 'culture', 'zh'], description: '分组键' },
        id: { type: 'number', description: 'move/remove 时的账号 ID' },
      },
    },
  },
  {
    name: 'save_creator_note',
    title: '存为选题或闪念',
    description: '将指定锋面观点（item_id）或全网争议议题卷宗（issue_id）存入本地「选题池」(topic) 或「闪念库」(memo)，同时导出为 Markdown 文件归档。',
    inputSchema: {
      type: 'object',
      required: ['kind'],
      properties: {
        item_id: { type: 'number', description: 'X 观点卡片 ID（与 issue_id 二选一）' },
        issue_id: { type: 'number', description: '全网争议议题 ID（与 item_id 二选一）' },
        kind: { type: 'string', enum: ['topic', 'memo'], description: 'topic=存为选题，memo=存闪念' },
        custom_note: { type: 'string', description: '可选：补充你的想法或切入笔记' },
      },
    },
  },
  {
    name: 'list_creator_notes',
    title: '查看已存选题与闪念',
    description: '读取本地已收藏的锋面选题池和闪念库（含 Markdown 归档路径），方便随时用于写作。',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['', 'topic', 'memo'], description: '留空返回全部' },
        limit: { type: 'number', description: '条数上限，默认 30' },
      },
    },
  },
  {
    name: 'configure_front',
    title: '配置锋面插件设置',
    description: '查看当前配置状态或更新 twitterapi.io Key、DeepSeek API Key、模型及 Markdown 归档目录（密钥仅安全保存在本地 0600 配置文件中）。',
    inputSchema: {
      type: 'object',
      properties: {
        twitterapi_key: { type: 'string', description: 'twitterapi.io API Key' },
        deepseek_key: { type: 'string', description: '可选：DeepSeek 或 OpenAI 兼容 API Key' },
        deepseek_base_url: { type: 'string', description: '可选：LLM Base URL，默认 https://api.deepseek.com' },
        deepseek_model: { type: 'string', description: '可选：LLM 模型名，默认 deepseek-chat' },
        export_dir: { type: 'string', description: '可选：选题/闪念 Markdown 导出根目录' },
      },
    },
  },

  /* -------------------- App-Only Interactive Tools -------------------- */
  {
    name: 'app_load_day',
    description: 'App internal: load daily data',
    inputSchema: { type: 'object', properties: { day: { type: 'string' }, view: { type: 'string' } } },
    _meta: APP_ONLY_META,
  },
  {
    name: 'app_fetch_multi_source',
    description: 'App internal: fetch multi-source hot signals and optionally run auto debate dossier LLM',
    inputSchema: {
      type: 'object',
      properties: { day: { type: 'string' }, run_llm: { type: 'boolean' }, max_issues: { type: 'number' } },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'app_issue_action',
    description: 'App internal: save debate issue as topic/memo or hide/unhide',
    inputSchema: {
      type: 'object',
      required: ['id', 'action'],
      properties: {
        id: { type: 'number' },
        action: { type: 'string', enum: ['topic', 'memo', 'hide', 'unhide'] },
        custom_note: { type: 'string' },
      },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'app_item_action',
    description: 'App internal: save topic/memo or hide/unhide',
    inputSchema: {
      type: 'object',
      required: ['id', 'action'],
      properties: {
        id: { type: 'number' },
        action: { type: 'string', enum: ['topic', 'memo', 'hide', 'unhide'] },
        custom_note: { type: 'string' },
      },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'app_load_accounts',
    description: 'App internal: load watchlist accounts and suggestions',
    inputSchema: { type: 'object', properties: {} },
    _meta: APP_ONLY_META,
  },
  {
    name: 'app_accounts_action',
    description: 'App internal: mutate watchlist accounts',
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['add', 'move', 'remove'] },
        handles: { type: 'string' },
        grp: { type: 'string' },
        id: { type: 'number' },
      },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'app_load_vault',
    description: 'App internal: load saved topics and memos',
    inputSchema: { type: 'object', properties: { kind: { type: 'string' } } },
    _meta: APP_ONLY_META,
  },
  {
    name: 'app_delete_note',
    description: 'App internal: delete saved note',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'number' } } },
    _meta: APP_ONLY_META,
  },
  {
    name: 'app_sync_live',
    description: 'App internal: sync from live gavinmind.com/front/',
    inputSchema: {
      type: 'object',
      properties: { days_count: { type: 'number' }, day: { type: 'string' } },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'app_run_fetch',
    description: 'App internal: fetch fresh X posts via twitterapi.io',
    inputSchema: {
      type: 'object',
      properties: { day: { type: 'string' }, run_llm: { type: 'boolean' } },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'app_get_settings',
    description: 'App internal: get settings and credit balance',
    inputSchema: { type: 'object', properties: { check_balance: { type: 'boolean' } } },
    _meta: APP_ONLY_META,
  },
  {
    name: 'app_save_settings',
    description: 'App internal: save settings',
    inputSchema: {
      type: 'object',
      properties: {
        twitterapi_key: { type: 'string' },
        deepseek_key: { type: 'string' },
        deepseek_base_url: { type: 'string' },
        deepseek_model: { type: 'string' },
        export_dir: { type: 'string' },
        poster_brand: { type: 'string' },
        poster_icloud_dir: { type: 'string' },
        poster_icloud_enabled: { type: 'boolean' },
        poster_issue_seq: { type: 'number' },
        enabled_sources: { type: 'object' },
        custom_rss_feeds: { type: 'array', items: { type: 'object' } },
      },
    },
    _meta: APP_ONLY_META,
  },
  {
    name: 'app_save_poster',
    description: 'App internal: save rendered opinion poster PNG locally and optionally to iCloud Drive',
    inputSchema: {
      type: 'object',
      required: ['png_base64'],
      properties: {
        day: { type: 'string' },
        author: { type: 'string' },
        issue_no: { type: 'string' },
        brand: { type: 'string' },
        png_base64: { type: 'string' },
        save_to_icloud: { type: 'boolean' },
        icloud_dir: { type: 'string' },
        increment_issue: { type: 'boolean' },
      },
    },
    _meta: APP_ONLY_META,
  },
];

const server = new Server(
  { name: 'opinion-front', version: '1.0.0' },
  { capabilities: { tools: {}, resources: {} } }
);

server.setRequestHandler(ListResourcesRequestSchema, async () => ({
  resources: [
    {
      uri: APP_URI,
      name: '锋面 · 每日观点',
      description: 'Opinion Front interactive neo-brutalist UI',
      mimeType: APP_MIME,
      _meta: { ui: { prefersBorder: false } },
    },
  ],
}));

server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
  if (req.params.uri !== APP_URI) {
    throw new Error(`Unknown resource: ${req.params.uri}`);
  }
  return {
    contents: [
      {
        uri: APP_URI,
        mimeType: APP_MIME,
        text: readAppHtml(),
        _meta: { ui: { prefersBorder: false } },
      },
    ],
  };
});

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

function okResult(text, structuredContent) {
  const out = { content: [{ type: 'text', text }] };
  if (structuredContent !== undefined) out.structuredContent = structuredContent;
  return out;
}

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const name = req.params.name;
  const args = req.params.arguments || {};

  try {
    switch (name) {
      case 'open_opinion_front': {
        const payload = buildDayPayload(args.day || '', args.view || 'issues');
        return okResult(summarizeDayForModel(payload), payload);
      }

      case 'fetch_multi_source': {
        const day = args.day || todayStr();
        const res = await fetchMultiSourceSignals(db, { day });
        let llm = null;
        if (args.run_llm && db.getConfig().deepseek_key) {
          llm = await runAutoIssuePipeline(db, day, { maxIssues: Number(args.max_issues || 6) });
        }
        const rep = Object.entries(res.report)
          .map(([k, v]) => `${k}: ${v.ok ? `${v.count}条` : `失败(${v.error})`}`)
          .join('｜');
        const msg = llm
          ? `全网多源采集并自动生成辩论卷宗完成（${day}）：采集 ${res.fetched} 条信号（${rep}），产出 ${llm.issues} 份全网争议辩论卷宗。`
          : `全网多源采集完成（${day}）：共入库 ${res.fetched} 条信号（${rep}），当前待聚类深读 ${res.counts.signals_pending} 条。请调用 get_pending_signals 进行跨平台聚类与「辩论交锋风」深度梳理。`;
        return okResult(msg, { ...res, llm });
      }

      case 'get_daily_issues': {
        const payload = buildDayPayload(args.day || '', 'issues');
        let list = (payload.issues || []).filter((i) => !i.hidden);
        if (args.category) list = list.filter((i) => i.category === args.category);
        list = list.slice(0, Number(args.limit || 15));

        const lines = [
          `# 锋面 2.0 · 全网争议榜 · ${payload.day}`,
          `监测信号 ${payload.signalCounts?.signals_total || 0} 条 → 深度争议议题 ${list.length} 份`,
        ];
        if (payload.dayRow?.issue_points?.length) {
          lines.push('\n## 今日全网锋面速览');
          payload.dayRow.issue_points.forEach((p, idx) => lines.push(`${idx + 1}. ${p}`));
        }
        for (const iss of list) {
          lines.push(
            `\n---\n### [#${iss.id}] [争议度 ${iss.controversy_score} · 热度 ${iss.heat_score} · ${iss.category_label}] ${iss.title}\n` +
            `> ${iss.hook}\n` +
            `- **覆盖平台**：${iss.platforms.join(' / ') || '全网'} ｜ **立场分布**：正方 ${iss.pro_pct}% / 反方 ${100 - iss.pro_pct}%\n` +
            `- **核心辩题**：**${iss.debate_motion}**\n` +
            `- **事件脉络**：${iss.background}\n` +
            `- **正方立场**：${iss.pro_case.stance}\n` +
            iss.pro_case.arguments.map((a) => `  - **${a.point}**：${a.reasoning}`).join('\n') + '\n' +
            `- **反方立场**：${iss.con_case.stance}\n` +
            iss.con_case.arguments.map((a) => `  - **${a.point}**：${a.reasoning}`).join('\n') + '\n' +
            (iss.cross_exam.length
              ? `- **回合交锋**：\n` + iss.cross_exam.map((r) => `  - **${r.round_title}**：质询「${r.challenge}」→ 反击「${r.rebuttal}」`).join('\n') + '\n'
              : '') +
            (iss.third_view ? `- **第三视角**：${iss.third_view}\n` : '') +
            (iss.creator_kit?.quote ? `- **金句**：「${iss.creator_kit.quote}」` : '')
          );
        }
        return okResult(lines.join('\n'), { day: payload.day, dayRow: payload.dayRow, issues: list });
      }

      case 'get_pending_signals': {
        const day = args.day || todayStr();
        const signals = getPendingSignalsForAI(db, {
          day,
          limit: Number(args.limit || 75),
          includeClustered: Boolean(args.include_clustered),
        });
        return okResult(
          JSON.stringify({ day, count: signals.length, signals }, null, 2),
          { day, count: signals.length, signals }
        );
      }

      case 'submit_issue_dossiers': {
        const day = args.day || todayStr();
        const res = applyIssueDossiers(db, day, {
          issues: args.issues || [],
          issue_points: args.issue_points,
          signal_ids_processed: args.signal_ids_processed || [],
        });
        return okResult(
          `已写回 ${res.saved} 份全网争议辩论卷宗（${day}，当日共 ${res.total_issues} 份议题）。可调用 open_opinion_front 展开交互面板查看。`,
          res
        );
      }

      case 'get_daily_front': {
        const payload = buildDayPayload(args.day || '', 'home');
        let list = payload.items.filter((i) => !i.hidden);
        if (args.group) list = list.filter((i) => i.grp === args.group);
        if (args.lane) list = list.filter((i) => i.lane === args.lane);
        list = list.slice(0, Number(args.limit || 25));

        const lines = [
          `# 锋面 · ${payload.day}`,
          payload.dayRow
            ? `更新：${payload.dayRow.ran_at}｜抓取 ${payload.dayRow.fetched} 条 → 观点 ${payload.dayRow.opinions} 条`
            : '暂无日报',
        ];
        if (payload.dayRow?.points?.length) {
          lines.push('\n## 今日要点');
          payload.dayRow.points.forEach((p, idx) => lines.push(`${idx + 1}. ${p}`));
        }
        if (payload.dayRow?.topics?.length) {
          lines.push('\n## 热议话题\n' + payload.dayRow.topics.map((t) => `${t.name}(${t.heat})`).join(' · '));
        }
        lines.push(`\n## 观点列表（${list.length} 条）`);
        for (const it of list) {
          const cj = it.crux_json || {};
          lines.push(
            `\n### [#${it.id}] [争议度 ${it.score} | ${it.topic || it.grp_label}] @${it.author}（${it.author_name}）\n` +
            `- **论点**：「${it.claim_zh}」\n` +
            (it.crux ? `- **争议焦点**：${it.crux}（支持 ${it.pro_pct}% / 反对 ${100 - it.pro_pct}%）\n` : '') +
            `- **数据**：回复 ${it.replies} / 引用 ${it.quotes} / 赞 ${it.likes} / 爆发 ${it.burst}×\n` +
            (cj.pro?.length ? `- **支持方**：${cj.pro.map((p) => `**${p.k}**(${p.t})`).join('；')}\n` : (it.pro_zh ? `- **支持方**：${it.pro_zh}\n` : '')) +
            (cj.con?.length ? `- **反对方**：${cj.con.map((p) => `**${p.k}**(${p.t})`).join('；')}\n` : (it.con_zh ? `- **反对方**：${it.con_zh}\n` : '')) +
            (it.angles?.length ? `- **切入角度**：${it.angles.join(' ／ ')}\n` : '') +
            `- **原帖**：${it.url}`
          );
        }
        return okResult(lines.join('\n'), { day: payload.day, dayRow: payload.dayRow, items: list });
      }

      case 'search_opinions': {
        const q = args.query || '';
        const days = Number(args.days || 30);
        const issues = db.searchIssues(q, days, 15);
        const items = db.searchItems(q, days, 20);
        if (!issues.length && !items.length) {
          return okResult(`最近 ${days} 天未找到包含「${q}」的全网争议议题或 X 观点。`, { issues: [], items: [] });
        }
        const parts = [];
        if (issues.length) {
          parts.push(`找到 ${issues.length} 份全网争议议题：\n` + issues.map(
            (iss) => `- [${iss.day} · 争议度 ${iss.controversy_score} · 议题#${iss.id}] ${iss.title}｜辩题：${iss.debate_motion}`
          ).join('\n'));
        }
        if (items.length) {
          parts.push(`找到 ${items.length} 条 X 观点：\n` + items.map(
            (it) => `- [${it.day} · 争议度 ${it.score} · #${it.id}] @${it.author}：「${it.claim_zh}」${it.crux ? `｜焦点：${it.crux}` : ''}｜${it.url}`
          ).join('\n'));
        }
        return okResult(parts.join('\n\n'), { issues, items });
      }

      case 'sync_from_live_site': {
        const res = await syncFromLiveSite(db, {
          daysCount: Number(args.days_count || 4),
          specificDay: args.day || '',
          includeAccounts: args.include_accounts !== false,
        });
        const msg = `现网同步完成：同步 ${res.syncedDays.length} 天（${res.syncedDays.map((d) => `${d.day}:${d.opinions}条`).join('、')}），共 ${res.totalItems} 条观点，关注名单 ${res.syncedAccounts} 位。`;
        return okResult(msg, res);
      }

      case 'fetch_x_candidates': {
        const day = args.day || todayStr();
        const fetched = await fetchXCandidates(db, { day, lane: args.lane || 'both' });
        let llm = null;
        if (args.run_llm && db.getConfig().deepseek_key) {
          llm = await runAutoLLM(db, day);
        }
        const msg = llm
          ? `抓取并自动分析完成（${day}）：抓到 ${fetched.fetched} 条，筛出观点 ${llm.opinions} 条，深读 ${llm.deepRead} 条。`
          : `抓取并打分完成（${day}）：共抓到 ${fetched.fetched} 条（全网线 ${fetched.webFetched} 条），当前待筛原帖 ${fetched.pending.raw_pending} 条、待深读 ${fetched.pending.deep_pending} 条。可调用 get_pending_for_ai 由当前模型直接筛选和深读。`;
        return okResult(msg, { ...fetched, llm });
      }

      case 'get_pending_for_ai': {
        const day = args.day || todayStr();
        const stage = Number(args.stage ?? 0);
        const list = await getPendingForAI(db, { day, stage, limit: Number(args.limit || 12) });
        return okResult(JSON.stringify({ day, stage, count: list.length, items: list }, null, 2), { day, stage, items: list });
      }

      case 'submit_ai_analysis': {
        const day = args.day || todayStr();
        if (args.kind === 'classify') {
          const n = applyClassification(db, day, args.items || []);
          return okResult(`已写回 ${n} 条观点筛选结果（${day}），当前待深读 ${db.getPendingCounts(day).deep_pending} 条。`);
        }
        if (args.kind === 'deep') {
          const n = applyDeepRead(db, day, args.items || []);
          return okResult(`已写回 ${n} 条争议焦点深读结果（${day}）。`);
        }
        if (args.kind === 'digest') {
          const d = recomputeDigestMeta(db, day, { points: args.points || [], source: 'local' });
          return okResult(`已更新 ${day} 日报要点与热议话题（共 ${d.opinions} 条观点）。`, d);
        }
        throw new Error('未知 kind');
      }

      case 'manage_watchlist': {
        if (args.action === 'list') {
          const accounts = db.getAccounts(false);
          const suggestions = db.getSuggestedAccounts();
          const summary = Object.entries(GROUPS)
            .map(([k, v]) => `${v}: ${accounts.filter((a) => a.grp === k).length} 人`)
            .join('｜');
          return okResult(`当前关注名单共 ${accounts.length} 人（${summary}），建议加入 ${suggestions.length} 人。`, { accounts, suggestions });
        }
        if (args.action === 'add') {
          const n = db.addAccounts(args.handles || '', args.group || 'tech');
          return okResult(`已加入 ${n} 个账号到「${GROUPS[args.group || 'tech'] || '科技/AI'}」。`);
        }
        if (args.action === 'move') {
          db.moveAccount(args.id, args.group || 'tech');
          return okResult(`已将账号 #${args.id} 移至「${GROUPS[args.group || 'tech']}」。`);
        }
        if (args.action === 'remove') {
          db.removeAccount(args.id);
          return okResult(`已移出账号 #${args.id}。`);
        }
        throw new Error('不支持的 action');
      }

      case 'save_creator_note': {
        const res = args.issue_id
          ? db.saveIssueNote(args.issue_id, args.kind, args.custom_note || '')
          : db.saveCreatorNote(args.item_id, args.kind, args.custom_note || '');
        const label = args.kind === 'topic' ? '选题池' : '闪念库';
        return okResult(`已存入本地${label}并导出 Markdown：${res.md_path}`, res);
      }

      case 'list_creator_notes': {
        const notes = db.listCreatorNotes(args.kind || '', Number(args.limit || 30));
        if (!notes.length) return okResult('本地选题池与闪念库目前为空。', { notes: [] });
        const txt = notes
          .map((n) => `- [${n.kind === 'topic' ? '选题' : '闪念'} · ${n.day} · 争议度 ${n.score}] ${n.author}：${n.title}（${n.md_path}）`)
          .join('\n');
        return okResult(`共 ${notes.length} 条归档：\n${txt}`, { notes });
      }

      case 'configure_front': {
        const patch = {};
        if (args.twitterapi_key !== undefined) patch.twitterapi_key = String(args.twitterapi_key).trim();
        if (args.deepseek_key !== undefined) patch.deepseek_key = String(args.deepseek_key).trim();
        if (args.deepseek_base_url !== undefined) patch.deepseek_base_url = String(args.deepseek_base_url).trim();
        if (args.deepseek_model !== undefined) patch.deepseek_model = String(args.deepseek_model).trim();
        if (args.export_dir !== undefined) patch.export_dir = String(args.export_dir).trim();
        if (Object.keys(patch).length > 0) db.saveConfig(patch);
        const pub = db.getPublicSettings();
        return okResult(`设置已更新：\n- twitterapi.io Key: ${pub.has_twitterapi_key ? pub.twitterapi_key_masked : '未配置'}\n- DeepSeek Key: ${pub.has_deepseek_key ? pub.deepseek_key_masked : '未配置（默认由 Antigravity 模型分析）'}\n- Markdown 导出目录: ${pub.export_dir}`, pub);
      }

      /* -------------------- App-Only Handlers -------------------- */
      case 'app_load_day': {
        const payload = buildDayPayload(args.day || '', args.view || 'issues');
        return okResult('ok', payload);
      }

      case 'app_fetch_multi_source': {
        const day = args.day || todayStr();
        const fetched = await fetchMultiSourceSignals(db, { day });
        let llm = null;
        if (args.run_llm && db.getConfig().deepseek_key) {
          llm = await runAutoIssuePipeline(db, day, { maxIssues: Number(args.max_issues || 6) });
        }
        const payload = buildDayPayload(day, 'issues');
        const msg = llm
          ? `全网采集并生成 ${llm.issues} 份辩论交锋卷宗`
          : `全网采集 ${fetched.fetched} 条多源信号，点击「让 Antigravity 梳理辩论卷宗」即可零成本生成`;
        return okResult(msg, { ok: true, msg, fetched, llm, payload });
      }

      case 'app_issue_action': {
        if (args.action === 'topic' || args.action === 'memo') {
          const res = db.saveIssueNote(args.id, args.action, args.custom_note || '');
          const label = args.action === 'topic' ? '已将辩论卷宗存进选题池并导出 Markdown' : '已存成闪念（#锋面）并导出 Markdown';
          return okResult(label, { ok: true, msg: label, ...res, vaultCounts: db.getVaultCounts() });
        }
        if (args.action === 'hide' || args.action === 'unhide') {
          db.toggleHideIssue(args.id, args.action === 'hide');
          const msg = args.action === 'hide' ? '已折叠该争议议题' : '已恢复显示';
          return okResult(msg, { ok: true, msg, hidden: args.action === 'hide' ? 1 : 0 });
        }
        throw new Error('未知操作');
      }

      case 'app_item_action': {
        if (args.action === 'topic' || args.action === 'memo') {
          const res = db.saveCreatorNote(args.id, args.action, args.custom_note || '');
          const label = args.action === 'topic' ? '已存进本地选题池并导出 Markdown' : '已存成闪念（#锋面）并导出 Markdown';
          return okResult(label, { ok: true, msg: label, ...res, vaultCounts: db.getVaultCounts() });
        }
        if (args.action === 'hide' || args.action === 'unhide') {
          db.toggleHide(args.id, args.action === 'hide');
          const msg = args.action === 'hide' ? '已标记为不感兴趣' : '已恢复显示';
          return okResult(msg, { ok: true, msg, hidden: args.action === 'hide' ? 1 : 0 });
        }
        throw new Error('未知操作');
      }

      case 'app_load_accounts': {
        return okResult('ok', {
          groups: GROUPS,
          accounts: db.getAccounts(false),
          suggestions: db.getSuggestedAccounts(),
        });
      }

      case 'app_accounts_action': {
        let msg = '';
        if (args.action === 'add') {
          const n = db.addAccounts(args.handles || '', args.grp || 'tech');
          msg = `已加入 ${n} 个账号`;
        } else if (args.action === 'move') {
          db.moveAccount(args.id, args.grp || 'tech');
          msg = '已换组';
        } else if (args.action === 'remove') {
          db.removeAccount(args.id);
          msg = '已移出名单';
        }
        return okResult(msg, {
          ok: true,
          msg,
          accounts: db.getAccounts(false),
          suggestions: db.getSuggestedAccounts(),
        });
      }

      case 'app_load_vault': {
        const notes = db.listCreatorNotes(args.kind || '', 100);
        return okResult('ok', {
          notes,
          vaultCounts: db.getVaultCounts(),
          export_dir: db.getConfig().export_dir,
        });
      }

      case 'app_delete_note': {
        db.deleteCreatorNote(args.id);
        return okResult('已删除', {
          ok: true,
          msg: '已删除归档',
          notes: db.listCreatorNotes('', 100),
          vaultCounts: db.getVaultCounts(),
        });
      }

      case 'app_sync_live': {
        const res = await syncFromLiveSite(db, {
          daysCount: Number(args.days_count || 4),
          specificDay: args.day || '',
          includeAccounts: true,
        });
        const payload = buildDayPayload(args.day || res.syncedDays[0]?.day || '', 'home');
        return okResult('ok', {
          ok: true,
          msg: `同步完成：${res.syncedDays.length} 天 / ${res.totalItems} 条观点 / ${res.syncedAccounts} 位名单`,
          payload,
        });
      }

      case 'app_run_fetch': {
        const day = args.day || todayStr();
        const fetched = await fetchXCandidates(db, { day, lane: 'both' });
        let llm = null;
        if (args.run_llm && db.getConfig().deepseek_key) {
          llm = await runAutoLLM(db, day);
        }
        const payload = buildDayPayload(day, 'home');
        const msg = llm
          ? `抓取并 AI 深读完成：共 ${llm.opinions} 条观点`
          : `已抓取 ${fetched.fetched} 条候选（待筛 ${fetched.pending.raw_pending} 条），点击「让 Antigravity 筛选深读」即可完成分析`;
        return okResult(msg, { ok: true, msg, fetched, llm, payload });
      }

      case 'app_get_settings': {
        if (args.check_balance && db.getConfig().twitterapi_key) {
          await checkBalance(db);
        }
        return okResult('ok', db.getPublicSettings());
      }

      case 'app_save_settings': {
        const patch = {};
        if (args.twitterapi_key !== undefined && args.twitterapi_key !== '__UNCHANGED__') {
          patch.twitterapi_key = String(args.twitterapi_key).trim();
        }
        if (args.deepseek_key !== undefined && args.deepseek_key !== '__UNCHANGED__') {
          patch.deepseek_key = String(args.deepseek_key).trim();
        }
        if (args.deepseek_base_url !== undefined) patch.deepseek_base_url = String(args.deepseek_base_url).trim();
        if (args.deepseek_model !== undefined) patch.deepseek_model = String(args.deepseek_model).trim();
        if (args.export_dir !== undefined && args.export_dir.trim()) patch.export_dir = String(args.export_dir).trim();
        if (args.poster_brand !== undefined && String(args.poster_brand).trim()) {
          patch.poster_brand = String(args.poster_brand).trim();
        }
        if (args.poster_icloud_dir !== undefined && String(args.poster_icloud_dir).trim()) {
          patch.poster_icloud_dir = String(args.poster_icloud_dir).trim();
        }
        if (args.poster_icloud_enabled !== undefined) {
          patch.poster_icloud_enabled = Boolean(args.poster_icloud_enabled);
        }
        if (args.poster_issue_seq !== undefined && Number(args.poster_issue_seq) > 0) {
          patch.poster_issue_seq = Math.floor(Number(args.poster_issue_seq));
        }
        if (args.enabled_sources && typeof args.enabled_sources === 'object') {
          patch.enabled_sources = args.enabled_sources;
        }
        if (Array.isArray(args.custom_rss_feeds)) {
          patch.custom_rss_feeds = args.custom_rss_feeds;
        }
        db.saveConfig(patch);
        if (patch.twitterapi_key) await checkBalance(db);
        return okResult('设置已保存', { ok: true, msg: '设置已保存', settings: db.getPublicSettings() });
      }

      case 'app_save_poster': {
        const res = db.savePosterImage({
          day: args.day || todayStr(),
          author: args.author || 'opinion',
          issueNo: args.issue_no || '',
          brand: args.brand || '',
          pngBase64: args.png_base64 || '',
          saveToIcloud: args.save_to_icloud,
          icloudDir: args.icloud_dir || '',
          incrementIssue: args.increment_issue !== false,
        });
        const msg = res.icloud_path
          ? `海报已导出并自动同步至 iCloud：${res.filename}`
          : res.icloud_error
            ? `已保存本地海报，但 iCloud 同步失败：${res.icloud_error}`
            : `海报已保存至本地：${res.filename}`;
        return okResult(msg, { ok: true, msg, ...res });
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err) {
    return {
      isError: true,
      content: [{ type: 'text', text: `执行失败：${err.message || String(err)}` }],
    };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
