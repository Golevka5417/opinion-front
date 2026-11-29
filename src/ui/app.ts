import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import {
  buildPosterDraftFromIssue,
  buildPosterDraftFromItem,
  buildSocialCaption,
  parsePointsText,
  PosterAccent,
  PosterDensity,
  PosterDraft,
  renderSwissPoster,
  serializePointsText,
} from './poster';

type ViewMode = 'issues' | 'home' | 'accounts' | 'vault' | 'settings';

interface State {
  view: ViewMode;
  today: string;
  day: string;
  days: string[];
  dayRow: any;
  items: any[];
  issues: any[];
  pending: { raw_pending: number; deep_pending: number; deep_done: number };
  signalCounts: { signals_total: number; signals_pending: number; signals_clustered: number };
  groups: Record<string, string>;
  issueCategories: Record<string, string>;
  vaultCounts: { topics: number; memos: number };
  accountsCount: number;
  settings: any;
  // UI filters (X opinions)
  grp: string;
  lane: string;
  unused: boolean;
  topic: string;
  sort: 'score' | 'heat';
  openIds: Set<number>;
  // UI filters (Global Issues 2.0)
  issueCat: string;
  issueSort: 'controversy' | 'heat';
  openIssueIds: Set<number>;
  // Accounts view
  accounts: any[];
  suggestions: any[];
  accountTab: string;
  bulkMode: boolean;
  // Vault view
  vaultKind: string;
  notes: any[];
  // Capabilities & status
  canMessage: boolean;
  canContext: boolean;
  canOpenLink: boolean;
  busyMsg: string;
  // Poster Studio
  posterDraft: PosterDraft | null;
  posterSaveIcloud: boolean;
  posterExporting: boolean;
  posterLastResult: { filename: string; local_path: string; icloud_path: string; icloud_error: string } | null;
}

const state: State = {
  view: 'issues',
  today: '',
  day: '',
  days: [],
  dayRow: null,
  items: [],
  issues: [],
  pending: { raw_pending: 0, deep_pending: 0, deep_done: 0 },
  signalCounts: { signals_total: 0, signals_pending: 0, signals_clustered: 0 },
  groups: {
    tech: '科技/AI',
    invest: '创业投资',
    biz: '商业营销',
    culture: '社会文化',
    zh: '中文圈',
  },
  issueCategories: {
    tech: '科技/AI',
    biz: '商业/经济',
    society: '社会/文化',
    policy: '公共/国际',
    life: '职场/生活',
  },
  vaultCounts: { topics: 0, memos: 0 },
  accountsCount: 0,
  settings: null,
  grp: '',
  lane: '',
  unused: false,
  topic: '',
  sort: 'score',
  openIds: new Set<number>(),
  issueCat: '',
  issueSort: 'controversy',
  openIssueIds: new Set<number>(),
  accounts: [],
  suggestions: [],
  accountTab: 'tech',
  bulkMode: false,
  vaultKind: '',
  notes: [],
  canMessage: false,
  canContext: false,
  canOpenLink: false,
  busyMsg: '',
  posterDraft: null,
  posterSaveIcloud: true,
  posterExporting: false,
  posterLastResult: null,
};

const app = new App({ name: 'Opinion Front', version: '2.0.0' }, {});
const rootEl = document.getElementById('app')!;
const toastEl = document.getElementById('frToast')!;
let toastTimer: number | undefined;

function toast(msg: string) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.hidden = true;
  }, 3000);
}

function esc(s: any): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(n: number): string {
  return (Number(n) || 0).toLocaleString('en-US');
}

function fmtDateTitle(day: string): string {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return day || '今日';
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const wd = ['日', '一', '二', '三', '四', '五', '六'][dt.getDay()];
  return `${m} 月 ${d} 日 · 周${wd}`;
}

function fmtAgo(item: any): string {
  if (item.posted_label) return item.posted_label;
  if (!item.posted_at) return '';
  const ts = Date.parse(item.posted_at.replace(' ', 'T') + 'Z');
  if (Number.isNaN(ts)) return item.posted_at;
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return item.posted_at.slice(5, 16);
}

function initials(name: string): string {
  const clean = String(name || '').replace(/[^A-Za-z0-9\u4e00-\u9fa5]/g, '');
  return (clean.slice(0, 2) || '?').toUpperCase();
}

function applyPayload(p: any) {
  if (!p || typeof p !== 'object') return;
  if (p.view) state.view = p.view;
  if (p.today) state.today = p.today;
  if (p.day) state.day = p.day;
  if (Array.isArray(p.days)) state.days = p.days;
  if ('dayRow' in p) state.dayRow = p.dayRow;
  if (Array.isArray(p.items)) {
    state.items = p.items;
    state.openIds = new Set<number>(p.items.slice(0, 3).map((i: any) => i.id));
  }
  if (Array.isArray(p.issues)) {
    state.issues = p.issues;
    state.openIssueIds = new Set<number>(p.issues.slice(0, 2).map((i: any) => i.id));
  }
  if (p.pending) state.pending = p.pending;
  if (p.signalCounts) state.signalCounts = p.signalCounts;
  if (p.groups) state.groups = p.groups;
  if (p.issueCategories) state.issueCategories = p.issueCategories;
  if (p.vaultCounts) state.vaultCounts = p.vaultCounts;
  if (typeof p.accountsCount === 'number') state.accountsCount = p.accountsCount;
  if (p.settings) state.settings = p.settings;
}

async function callServer(name: string, args: Record<string, any> = {}) {
  const res: any = await app.callServerTool({ name, arguments: args });
  if (res?.isError) {
    const txt = res.content?.[0]?.text || '操作失败';
    throw new Error(txt);
  }
  return res?.structuredContent ?? {};
}

async function openExternal(url: string) {
  if (!url) return;
  if (state.canOpenLink) {
    await app.openLink({ url });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

async function sendToChat(text: string) {
  if (state.canMessage) {
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text }],
    });
    toast('已发送到当前 Antigravity 对话');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('当前为独立全屏视图，已复制提示词，粘贴到对话即可');
  } catch {
    toast('请在侧边栏或对话内打开锋面以一键发送消息');
  }
}

async function attachContext(text: string) {
  if (!state.canContext) return;
  await app.updateModelContext({
    content: [{ type: 'text', text }],
  });
  toast('已附加该观点到你的下一条对话消息');
}

/* ------------------------------------------------------------------ Renderers */

function renderHeader(): string {
  const vTotal = state.vaultCounts.topics + state.vaultCounts.memos;
  const visibleIssues = state.issues.filter((i) => !i.hidden).length;
  return `
    <header class="fr-blk fr-hero">
      <div class="fr-hero-top">
        <div>
          <div class="fr-eyebrow">ANTIGRAVITY · GLOBAL CONTROVERSY RADAR · V2.0</div>
          <h1>锋面<small>OPINION FRONT</small></h1>
        </div>
        <nav class="fr-nav" aria-label="视图切换">
          <button class="fr-navbtn${state.view === 'issues' ? ' on' : ''}" data-nav="issues">全网争议榜 ${visibleIssues ? `<span class="fr-badge">${visibleIssues}</span>` : ''}</button>
          <button class="fr-navbtn${state.view === 'home' ? ' on' : ''}" data-nav="home">X 观点流</button>
          <button class="fr-navbtn${state.view === 'accounts' ? ' on' : ''}" data-nav="accounts">关注名单 <span class="fr-badge">${state.accountsCount}</span></button>
          <button class="fr-navbtn${state.view === 'vault' ? ' on' : ''}" data-nav="vault">选题/闪念 <span class="fr-badge">${vTotal}</span></button>
          <button class="fr-navbtn${state.view === 'settings' ? ' on' : ''}" data-nav="settings">引擎设置</button>
        </nav>
      </div>
      <p>冷暖气团撞在一起的地方，天气变化最剧烈。每天全网监测中英文最高热度事件、新闻与观点，以争议程度为收录标准，跨平台聚合成「辩论交锋卷宗」——完整立论、回合质询、第三视角与创作弹药一步到位。</p>
    </header>
  `;
}

function renderIssueCard(iss: any): string {
  const isOpen = state.openIssueIds.has(iss.id);
  const pp = Number(iss.pro_pct ?? 50);
  const cp = 100 - pp;
  const savedTopic = (Number(iss.saved) & 1) !== 0;
  const savedMemo = (Number(iss.saved) & 2) !== 0;
  const platforms: string[] = Array.isArray(iss.platforms) ? iss.platforms : [];

  const renderDebateSide = (side: 'pro' | 'con', label: string, data: any) => {
    const args = Array.isArray(data?.arguments) ? data.arguments : [];
    const voices = Array.isArray(data?.voices) ? data.voices : [];
    return `
      <div class="fr-camp fr-dcamp ${side}">
        <h4>${esc(label)}</h4>
        ${data?.stance ? `<div class="fr-dstance">${esc(data.stance)}</div>` : ''}
        <ol class="fr-dargs">
          ${args.map((a: any) => `
            <li>
              <div class="fr-darg-pt"><b>${esc(a.point || '')}</b></div>
              <p class="fr-darg-rs">${esc(a.reasoning || '')}</p>
              ${a.premise ? `<div class="fr-darg-pr"><span>隐含前提</span>${esc(a.premise)}</div>` : ''}
            </li>
          `).join('')}
        </ol>
        ${voices.length ? `
          <div class="fr-dvoices">
            ${voices.map((v: any) => `
              <div class="fr-voice">
                <b>[${esc(v.platform || '全网')} · ${esc(v.author || '热评')}]</b>
                “${esc(v.quote || '')}”
                ${v.url ? ` <button class="fr-link-inline" data-open-url="${esc(v.url)}">原链 ↗</button>` : ''}
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;
  };

  const crossExamHtml = Array.isArray(iss.cross_exam) && iss.cross_exam.length
    ? `
      <div class="fr-cross">
        <div class="fr-dsec-hd"><span>CROSS-EXAMINATION</span>回合式互相质询</div>
        <div class="fr-cross-list">
          ${iss.cross_exam.map((r: any, idx: number) => `
            <div class="fr-cross-round">
              <div class="fr-cross-title">ROUND ${idx + 1} · ${esc(r.round_title || '核心交锋')}</div>
              <div class="fr-cross-q"><b>质询</b><p>${esc(r.challenge || '')}</p></div>
              <div class="fr-cross-a"><b>反击</b><p>${esc(r.rebuttal || '')}</p></div>
            </div>
          `).join('')}
        </div>
      </div>
    `
    : '';

  const thirdViewHtml = iss.third_view
    ? `
      <div class="fr-third">
        <div class="fr-dsec-hd"><span>THIRD PERSPECTIVE</span>第三视角 · 破局洞察</div>
        <p>${esc(iss.third_view)}</p>
      </div>
    `
    : '';

  const kit = iss.creator_kit || {};
  const kitHtml = (kit.opening_script || (kit.angles && kit.angles.length) || kit.quote)
    ? `
      <div class="fr-angle">
        <h4>创作者弹药库</h4>
        ${kit.opening_script ? `<div class="fr-dopen"><b>开场白参考：</b>${esc(kit.opening_script)}</div>` : ''}
        ${Array.isArray(kit.angles) && kit.angles.length
          ? `<ul>${kit.angles.map((a: string) => `<li>${esc(a)}</li>`).join('')}${kit.quote ? `<li>传播金句：「${esc(kit.quote)}」</li>` : ''}</ul>`
          : (kit.quote ? `<ul><li>传播金句：「${esc(kit.quote)}」</li></ul>` : '')}
      </div>
    `
    : '';

  const sourcesHtml = Array.isArray(iss.sources) && iss.sources.length
    ? `
      <div class="fr-dsources">
        <span class="fr-dsources-lbl">聚合信源 (${iss.sources.length})：</span>
        ${iss.sources.slice(0, 6).map((s: any) => `
          <button class="fr-src-chip" data-open-url="${esc(s.url || '')}">[${esc(s.platform || '源')}] ${esc(String(s.title || s.source_name || '').slice(0, 28))} ↗</button>
        `).join('')}
      </div>
    `
    : '';

  return `
    <article class="fr-op fr-issue${isOpen ? ' is-open' : ''}${iss.hidden ? ' is-hidden' : ''}" data-issue-id="${iss.id}">
      <div class="fr-score${iss.controversy_score < 85 ? ' w' : ''}">
        <b>${iss.controversy_score}</b>
        <span>争议度</span>
        <em class="fr-heat-mini">热 ${iss.heat_score}</em>
      </div>
      <div class="fr-opb">
        <div class="fr-who">
          <span class="fr-pill cold">${esc(iss.category_label || '热点')}</span>
          ${platforms.map((pl) => `<span class="fr-pill g">${esc(pl)}</span>`).join('')}
          ${iss.hidden ? '<span class="fr-pill hot">已折叠</span>' : ''}
        </div>
        <h3 class="fr-issue-title">${esc(iss.title)}</h3>
        ${iss.hook ? `<div class="fr-issue-hook">${esc(iss.hook)}</div>` : ''}
        ${iss.debate_motion ? `
          <div class="fr-crux-q fr-crux-q--motion">
            <span>核心辩题</span>${esc(iss.debate_motion)}
            <em>正方 ${pp}% · 反方 ${cp}%</em>
          </div>
        ` : ''}

        <div class="fr-more fr-dossier">
          ${iss.background ? `
            <div class="fr-dctx">
              <div class="fr-dsec-hd"><span>CONTEXT</span>完整事件脉络</div>
              <p>${esc(iss.background)}</p>
            </div>
          ` : ''}

          <div class="fr-crux">
            <div class="fr-crux-bar"><em style="width:${pp}%"></em><b>正方 ${pp}%</b><i>反方 ${cp}%</i></div>
            <div class="fr-camps fr-camps--debate">
              ${renderDebateSide('pro', '正方完整立论', iss.pro_case)}
              ${renderDebateSide('con', '反方完整立论', iss.con_case)}
            </div>
          </div>

          ${crossExamHtml}
          ${thirdViewHtml}
          ${kitHtml}
          ${sourcesHtml}
        </div>

        <div class="fr-acts">
          <button class="fr-act" data-issue-toggle="${iss.id}">${isOpen ? '收起辩论卷宗' : '展开完整辩论卷宗'}</button>
          <button class="fr-act${savedTopic ? ' done' : ''}" data-issue-act="topic" data-id="${iss.id}">${savedTopic ? '✓ 已存选题' : '存为选题'}</button>
          <button class="fr-act${savedMemo ? ' done' : ''}" data-issue-act="memo" data-id="${iss.id}">${savedMemo ? '✓ 已存闪念' : '存闪念'}</button>
          <button class="fr-act poster" data-issue-poster="${iss.id}">生成海报</button>
          <button class="fr-act ai" data-issue-ask="${iss.id}">${state.canMessage ? '问 AI 深挖' : '复制深挖提示'}</button>
          <button class="fr-act hot" data-issue-act="${iss.hidden ? 'unhide' : 'hide'}" data-id="${iss.id}">${iss.hidden ? '恢复显示' : '不感兴趣'}</button>
        </div>
      </div>
    </article>
  `;
}

function renderIssues(): string {
  const sc = state.signalCounts || { signals_total: 0, signals_pending: 0, signals_clustered: 0 };
  const visible = state.issues.filter((i) => !i.hidden);
  let filtered = visible.filter((i) => !state.issueCat || i.category === state.issueCat);
  filtered = [...filtered].sort((a, b) =>
    state.issueSort === 'heat'
      ? (b.heat_score - a.heat_score) || (b.controversy_score - a.controversy_score)
      : (b.controversy_score - a.controversy_score) || (b.heat_score - a.heat_score)
  );

  const issuePoints: string[] = Array.isArray(state.dayRow?.issue_points) ? state.dayRow.issue_points : [];
  const days = state.days.slice(0, 7);

  return `
    <section class="fr-blk">
      <div class="fr-sbody">
        <div class="fr-top">
          <div>
            <h2>${esc(fmtDateTitle(state.day))} · 全网争议榜</h2>
            <div class="fr-meta">
              ${sc.signals_total
                ? `已监测多源信号 ${sc.signals_total} 条 → 精选争议议题 ${visible.length} 份`
                : '尚未采集今日全网热点，点击右侧「采集全网热点」即可免费拉取知乎/微博/B站/HN/Reddit/主流新闻与 X 信号'}
            </div>
          </div>
          <div class="fr-top-actions">
            <button class="fr-act main" data-action="fetch_multi" ${state.busyMsg ? 'disabled' : ''}>采集全网热点</button>
            ${sc.signals_pending > 0
              ? `<button class="fr-act ai" data-action="ai_cluster_issues" ${state.busyMsg ? 'disabled' : ''}>让 Antigravity 梳理辩论卷宗（${sc.signals_pending} 条信号）</button>`
              : ''}
          </div>
        </div>

        ${state.busyMsg ? `<div class="fr-banner">⏳ ${esc(state.busyMsg)}</div>` : ''}

        ${days.length > 0 ? `
          <div class="fr-days">
            ${days.map((d) => `<button class="fr-day${d === state.day ? ' on' : ''}" data-day="${esc(d)}">${esc(d.slice(5))}</button>`).join('')}
            <input type="date" id="frCal" class="fr-cal" value="${esc(state.day)}" max="${esc(state.today)}" />
          </div>
        ` : ''}

        ${issuePoints.length > 0 ? `
          <div class="fr-brief fr-brief--single">
            <div class="fr-b1">
              <h3>今日全网锋面速览</h3>
              <ol>${issuePoints.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>
            </div>
          </div>
        ` : ''}

        <div class="fr-filters">
          <button class="fr-fbtn${state.issueCat === '' ? ' on' : ''}" data-icat="">全部 ${visible.length}</button>
          ${Object.entries(state.issueCategories).map(([k, v]) => {
            const cnt = visible.filter((i) => i.category === k).length;
            return `<button class="fr-fbtn${state.issueCat === k ? ' on' : ''}" data-icat="${k}">${esc(v)} ${cnt}</button>`;
          }).join('')}
          <div class="fr-sort">
            <button class="fr-fbtn${state.issueSort === 'controversy' ? ' on' : ''}" data-isort="controversy">按争议度</button>
            <button class="fr-fbtn${state.issueSort === 'heat' ? ' on' : ''}" data-isort="heat">按全网热度</button>
          </div>
        </div>

        ${filtered.length === 0
          ? `<div class="fr-empty">
              <b>${sc.signals_pending > 0 ? `已入库 ${sc.signals_pending} 条多源热点信号，等待梳理` : '今日全网争议榜暂无卷宗'}</b>
              <span>${sc.signals_pending > 0
                ? '点击上方「让 Antigravity 梳理辩论卷宗」，即可用当前对话模型零成本聚类筛选并生成完整辩论交锋卷宗。'
                : '点击「采集全网热点」，一键拉取中英文全网热榜与社区讨论（零额外付费 API）。'}</span>
            </div>`
          : `<div class="fr-cards">${filtered.map(renderIssueCard).join('')}</div>`}
      </div>
    </section>
  `;
}

function renderCard(it: any): string {
  const isOpen = state.openIds.has(it.id);
  const ratio = it.likes ? (it.replies / it.likes).toFixed(2) : '0.00';
  const burstStr = String(Number(it.burst || 1).toFixed(1)).replace(/\.0$/, '');
  const cj = it.crux_json || {};
  const pp = Number(it.pro_pct ?? 50);
  const cp = 100 - pp;
  const savedTopic = (Number(it.saved) & 1) !== 0;
  const savedMemo = (Number(it.saved) & 2) !== 0;

  const renderCamp = (side: 'pro' | 'con', label: string) => {
    const pts = Array.isArray(cj[side]) ? cj[side] : [];
    const voice = cj[`${side}_voice`];
    const voiceHtml =
      voice && Number(voice.l) >= 20
        ? `<div class="fr-voice">高赞回复：“${esc(voice.zh)}”（${Number(voice.l) >= 1000 ? `${(voice.l / 1000).toFixed(1)}k` : voice.l} 赞）</div>`
        : '';
    return `
      <div class="fr-camp ${side}">
        <h4>${esc(label)}</h4>
        <ol>${pts.map((p: any) => `<li><b>${esc(p.k)}</b>：${esc(p.t)}</li>`).join('')}</ol>
        ${voiceHtml}
      </div>
    `;
  };

  let cruxBlock = '';
  if (it.crux && ((cj.pro && cj.pro.length) || (cj.con && cj.con.length))) {
    cruxBlock = `
      <div class="fr-crux">
        <div class="fr-crux-q"><span>争议焦点</span>${esc(it.crux)}</div>
        <div class="fr-crux-bar"><em style="width:${pp}%"></em><b>支持 ${pp}%</b><i>反对 ${cp}%</i></div>
        <div class="fr-camps">
          ${renderCamp('pro', '支持方的核心论点')}
          ${renderCamp('con', '反对方的核心论点')}
        </div>
      </div>
    `;
  } else if (it.pro_zh || it.con_zh) {
    cruxBlock = `
      <div class="fr-camps">
        <div class="fr-camp pro"><h4>支持方 · 约 ${pp}%</h4>${esc(it.pro_zh)}</div>
        <div class="fr-camp con"><h4>反对方 · 约 ${cp}%</h4>${esc(it.con_zh)}</div>
      </div>
    `;
  }

  const anglesHtml =
    Array.isArray(it.angles) && it.angles.length
      ? `<div class="fr-angle"><h4>给你的切入角度</h4><ul>${it.angles.map((a: string) => `<li>${esc(a)}</li>`).join('')}${it.quote_line ? `<li>短句可做语录卡：「${esc(it.quote_line)}」</li>` : ''}</ul></div>`
      : '';

  return `
    <article class="fr-op${isOpen ? ' is-open' : ''}${it.hidden ? ' is-hidden' : ''}" data-id="${it.id}">
      <div class="fr-score${it.score < 85 ? ' w' : ''}"><b>${it.score}</b><span>争议度</span></div>
      <div class="fr-opb">
        <div class="fr-who">
          <span class="fr-av${it.lane === 'web' ? ' fr-av--web' : ''}">${esc(initials(it.author_name || it.author))}</span>
          <b>${esc(it.author_name || it.author)}</b>
          <span>@${esc(it.author)}${fmtAgo(it) ? ` · ${esc(fmtAgo(it))}` : ''}</span>
          ${it.lane === 'web'
            ? '<span class="fr-pill g">全网 · 名单外</span>'
            : `<span class="fr-pill cold">名单 · ${esc(state.groups[it.grp] || it.grp || '综合')}</span>`}
          ${(it.pro_zh || it.crux) && pp < 50 ? '<span class="fr-pill hot">被反驳</span>' : ''}
          ${it.topic ? `<span class="fr-pill">${esc(it.topic)}</span>` : ''}
          ${it.hidden ? '<span class="fr-pill hot">已隐藏</span>' : ''}
        </div>
        <div class="fr-claim">「${esc(it.claim_zh)}」</div>
        ${it.crux ? `<div class="fr-crux-q fr-crux-q--mini"><span>争议焦点</span>${esc(it.crux)}<em>支持 ${pp}% · 反对 ${cp}%</em></div>` : ''}
        <div class="fr-more">
          <div class="fr-orig">
            <span class="fr-en">${esc(it.text_en)}</span>
            ${it.text_zh && it.text_zh !== it.text_en ? `中文：${esc(it.text_zh)}` : ''}
          </div>
        </div>
        <div class="fr-sig">
          <span>回复 <b>${fmtNum(it.replies)}</b></span>
          <span>引用 <b>${fmtNum(it.quotes)}</b></span>
          <span>赞 <b>${fmtNum(it.likes)}</b></span>
          <span>回复比 <b class="r">${ratio}</b></span>
          <span>爆发 <b class="r">${burstStr}×</b></span>
        </div>
        <div class="fr-more">
          ${cruxBlock}
          ${anglesHtml}
        </div>
        <div class="fr-acts">
          <button class="fr-act main${savedTopic ? ' done' : ''}" data-card-act="topic" data-id="${it.id}">${savedTopic ? '已存选题 ✓' : '存为选题'}</button>
          <button class="fr-act${savedMemo ? ' done' : ''}" data-card-act="memo" data-id="${it.id}">${savedMemo ? '已存闪念 ✓' : '存闪念'}</button>
          <button class="fr-act ai" data-card-act="ask_ai" data-id="${it.id}">${state.canMessage ? '问 AI 拆解' : '复制拆解提示'}</button>
          ${state.canContext ? `<button class="fr-act" data-card-act="attach" data-id="${it.id}">附加到对话</button>` : ''}
          <button class="fr-act poster" data-card-act="poster" data-id="${it.id}">生成海报</button>
          <button class="fr-act" data-open-url="${esc(it.url)}">原帖 ↗</button>
          <button class="fr-act" data-toggle-card="${it.id}">${isOpen ? '收起 ▴' : '展开全部 ▾'}</button>
          <button class="fr-act" data-card-act="${it.hidden ? 'unhide' : 'hide'}" data-id="${it.id}">${it.hidden ? '恢复' : '不感兴趣'}</button>
        </div>
      </div>
    </article>
  `;
}

function renderHome(): string {
  const row = state.dayRow;
  const shownDays = state.days.slice(0, 4);
  if (state.today && !shownDays.includes(state.today)) {
    shownDays.unshift(state.today);
    shownDays.splice(4);
  }

  const grpCounts: Record<string, number> = {};
  let visibleCount = 0;
  for (const it of state.items) {
    if (!it.hidden) {
      visibleCount++;
      grpCounts[it.grp] = (grpCounts[it.grp] || 0) + 1;
    }
  }

  const filtered = state.items
    .filter((it) => {
      if (state.grp && it.grp !== state.grp) return false;
      if (state.lane && it.lane !== state.lane) return false;
      if (state.unused && Number(it.saved) !== 0) return false;
      if (state.topic && it.topic !== state.topic) return false;
      return true;
    })
    .sort((a, b) => Number(b[state.sort] || 0) - Number(a[state.sort] || 0));

  const balText =
    state.settings?.last_balance_usd != null
      ? ` · X 余额 $${state.settings.last_balance_usd}`
      : '';

  const pendingBar =
    state.pending.raw_pending > 0 || state.pending.deep_pending > 0
      ? `
        <div class="fr-pending-bar">
          <span>待 AI 处理队列：待筛选原帖 <b>${state.pending.raw_pending}</b> 条，待深读观点 <b>${state.pending.deep_pending}</b> 条。</span>
          <button class="fr-act main" data-action="ai_process">让 Antigravity 筛选与深读</button>
        </div>
      `
      : '';

  const metaLine = row
    ? `${esc((row.ran_at || '').slice(11, 16) || '已更新')} 更新 · 抓取 ${fmtNum(row.fetched)} 条 → 观点 ${row.opinions} 条 · ${row.source === 'live_sync' ? '现网同步' : '本地引擎'}${balText}`
    : `这一天本地还没有日报${balText}`;

  const bodyHtml = !row || state.items.length === 0
    ? `
      <div class="fr-empty">
        <b>${state.day === state.today ? '今天本地还没有锋面日报' : `${esc(state.day)} 没有本地日报`}</b>
        <span>你可以一键同步 gavinmind.com/front/ 的最新日报（免重复扣费），或配置 twitterapi.io Key 直接本地抓取 X。</span>
        <div class="fr-acts">
          <button class="fr-act main" data-action="sync_live">一键同步现网日报</button>
          <button class="fr-act" data-action="fetch_local">本地抓取 X</button>
          ${state.days[0] && state.days[0] !== state.day ? `<button class="fr-act" data-day="${esc(state.days[0])}">看最近一期 (${esc(state.days[0])})</button>` : ''}
        </div>
      </div>
    `
    : `
      <div class="fr-brief">
        <div class="fr-b1">
          <div class="fr-eyebrow">今日要点</div>
          ${row.points?.length
            ? `<ol>${row.points.map((p: string) => `<li>${esc(p)}</li>`).join('')}</ol>`
            : '<div class="fr-meta">暂无今日要点，可让 Antigravity 自动总结。</div>'}
        </div>
        <div class="fr-b2">
          <div class="fr-eyebrow">热议话题</div>
          ${(row.topics || []).map((tp: any) => `
            <button class="fr-topic${state.topic === tp.name ? ' on' : ''}" data-topic="${esc(tp.name)}">
              <span>${esc(tp.name)}</span>
              <span class="fr-heat"><em style="width:${Number(tp.heat) || 50}%"></em></span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="fr-filters" aria-label="筛选">
        <button class="fr-fbtn${state.grp === '' ? ' on' : ''}" data-grp="">全部 ${visibleCount}</button>
        ${Object.entries(state.groups).map(([k, v]) => grpCounts[k]
          ? `<button class="fr-fbtn${state.grp === k ? ' on' : ''}" data-grp="${k}">${esc(v)} ${grpCounts[k]}</button>`
          : '').join('')}
        <span class="fr-fsep"></span>
        <button class="fr-fbtn${state.sort === 'score' ? ' on' : ''}" data-sort="score">按争议度</button>
        <button class="fr-fbtn${state.sort === 'heat' ? ' on' : ''}" data-sort="heat">按热度</button>
        <span class="fr-fsep"></span>
        <button class="fr-fbtn${state.lane === 'list' ? ' on' : ''}" data-lane="list">只看名单</button>
        <button class="fr-fbtn${state.lane === 'web' ? ' on' : ''}" data-lane="web">只看全网</button>
        <button class="fr-fbtn${state.unused ? ' on' : ''}" data-unused="1">未用过</button>
        ${state.topic ? `<span class="fr-topicon">话题：${esc(state.topic)}（再点取消）</span>` : ''}
      </div>

      <div class="fr-cards">
        ${filtered.length ? filtered.map(renderCard).join('') : '<div class="fr-empty"><b>当前筛选条件下没有观点</b><span>点击「全部」或清除筛选即可恢复。</span></div>'}
      </div>
    `;

  return `
    <section class="fr-blk">
      <div class="fr-sbody">
        <div class="fr-top">
          <div>
            <div class="fr-eyebrow">锋面 · 每日观点</div>
            <h2>${esc(fmtDateTitle(state.day))}</h2>
            <div class="fr-meta">${metaLine}${state.busyMsg ? `<span class="fr-status">· ${esc(state.busyMsg)}</span>` : ''}</div>
          </div>
          <div class="fr-days">
            ${shownDays.map((d) => `
              <button class="fr-day${d === state.day ? ' on' : ''}" data-day="${esc(d)}">${d === state.today ? '今天' : esc(d.slice(5))}</button>
            `).join('')}
            <label class="fr-day fr-cal">日历<input type="date" id="frCal" value="${esc(state.day)}" max="${esc(state.today)}"></label>
            <button class="fr-act" data-action="sync_live"${state.busyMsg ? ' disabled' : ''}>同步现网</button>
            <button class="fr-act main" data-action="fetch_local"${state.busyMsg ? ' disabled' : ''}>本地抓 X</button>
          </div>
        </div>
        ${pendingBar}
        ${bodyHtml}
        <div class="fr-note">
          争议度 = 0.45×回复比 + 0.30×引用比 + 0.25×爆发倍数（叠加回复规模权重）。支持一键同步 gavinmind.com/front/，也支持在本地独立运行全套抓取、打分与 Antigravity 深读。
        </div>
      </div>
    </section>
  `;
}

function renderAccounts(): string {
  const byGrp: Record<string, any[]> = {};
  for (const k of Object.keys(state.groups)) byGrp[k] = [];
  for (const a of state.accounts) {
    if (!byGrp[a.grp]) byGrp[a.grp] = [];
    byGrp[a.grp].push(a);
  }
  const activeList = byGrp[state.accountTab] || [];

  return `
    <section class="fr-blk">
      <div class="fr-sbody">
        <div class="fr-top">
          <div>
            <div class="fr-eyebrow">关注名单 · WATCHLIST</div>
            <h2>关注名单（${state.accounts.length} 人）</h2>
            <div class="fr-meta">名单线每天抓这些人过去 24 小时点赞 ≥300 的原创帖；「上榜次数」为近 30 天成为观点卡的次数。</div>
          </div>
          <button class="fr-act" data-action="sync_live"${state.busyMsg ? ' disabled' : ''}>从现网同步名单</button>
        </div>

        <form class="fr-addrow" id="frAddForm">
          ${state.bulkMode
            ? '<textarea id="frAddInput" rows="4" placeholder="一行一个，或空格隔开：@naval  https://x.com/paulg …" style="flex:1 1 100%"></textarea>'
            : '<input id="frAddInput" type="text" placeholder="@用户名，或粘贴多个 / 主页链接，空格或换行隔开" />'}
          <select id="frAddGrp">
            ${Object.entries(state.groups).map(([k, v]) => `<option value="${k}"${k === state.accountTab ? ' selected' : ''}>${esc(v)}</option>`).join('')}
          </select>
          <button class="fr-act main" type="submit">加入名单</button>
          <button class="fr-act" type="button" data-action="toggle_bulk">${state.bulkMode ? '单行输入' : '批量粘贴'}</button>
        </form>

        <div class="fr-groups">
          ${Object.entries(state.groups).map(([k, v]) => `
            <button class="fr-fbtn${state.accountTab === k ? ' on' : ''}" data-acc-tab="${k}">${esc(v)} ${(byGrp[k] || []).length}</button>
          `).join('')}
        </div>

        <div class="fr-list">
          ${activeList.map((a) => `
            <div class="fr-acc" data-acc-id="${a.id}">
              <span class="fr-av">${esc(initials(a.name || a.handle))}</span>
              <div class="fr-t">
                <b><button type="button" data-open-url="https://x.com/${esc(a.handle)}">${esc(a.name || a.handle)}</button></b>
                <span>@${esc(a.handle)}${a.followers_fmt ? ` · ${esc(a.followers_fmt)}粉` : ''}</span>
              </div>
              <div class="fr-hit">上榜 ${a.hits} 次</div>
              <div class="fr-accops">
                <select data-acc-move="${a.id}">
                  ${Object.entries(state.groups).map(([gk, gv]) => `<option value="${gk}"${gk === a.grp ? ' selected' : ''}>${esc(gv)}</option>`).join('')}
                </select>
                <button type="button" class="fr-x" data-acc-remove="${a.id}" title="移出名单">×</button>
              </div>
            </div>
          `).join('')}
        </div>

        ${state.suggestions.length ? `
          <div class="fr-eyebrow">建议加入（名单外，近 7 天上榜 ≥3 次）</div>
          <div class="fr-list">
            ${state.suggestions.map((s) => `
              <div class="fr-acc">
                <span class="fr-av fr-av--web">+</span>
                <div class="fr-t"><b>${esc(s.name)}</b><span>@${esc(s.author)}${s.followers_fmt ? ` · ${esc(s.followers_fmt)}粉` : ''}</span></div>
                <div class="fr-hit">上榜 ${s.n} 次</div>
                <button class="fr-act" data-suggest-add="${esc(s.author)}">加入</button>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    </section>
  `;
}

function renderVault(): string {
  const filtered = state.vaultKind
    ? state.notes.filter((n) => n.kind === state.vaultKind)
    : state.notes;

  return `
    <section class="fr-blk">
      <div class="fr-sbody">
        <div class="fr-top">
          <div>
            <div class="fr-eyebrow">LOCAL ARCHIVE · FREEHOLD</div>
            <h2>选题池与闪念库</h2>
            <div class="fr-meta">导出目录：${esc(state.settings?.export_dir || '')}（所有条目同时保存为本地 Markdown）</div>
          </div>
        </div>

        <div class="fr-filters">
          <button class="fr-fbtn${state.vaultKind === '' ? ' on' : ''}" data-vault-kind="">全部 ${state.notes.length}</button>
          <button class="fr-fbtn${state.vaultKind === 'topic' ? ' on' : ''}" data-vault-kind="topic">选题池 ${state.vaultCounts.topics}</button>
          <button class="fr-fbtn${state.vaultKind === 'memo' ? ' on' : ''}" data-vault-kind="memo">闪念库 ${state.vaultCounts.memos}</button>
        </div>

        ${filtered.length === 0
          ? '<div class="fr-empty"><b>还没有收藏的选题或闪念</b><span>在「每日观点」中点击卡片的「存为选题」或「存闪念」，会自动沉淀到这里并导出 Markdown。</span></div>'
          : `<div class="fr-cards">${filtered.map((n) => `
              <div class="fr-vault-card">
                <div class="fr-who">
                  <span class="fr-pill ${n.kind === 'topic' ? 'cold' : 'g'}">${n.kind === 'topic' ? '选题' : '闪念'}</span>
                  <b>${esc(n.title)}</b>
                  <span>@${esc(n.author)} · ${esc(n.day)} · 争议度 ${n.score}</span>
                </div>
                <div class="fr-vault-content">${esc(n.content)}</div>
                <div class="fr-acts">
                  <button class="fr-act ai" data-vault-write="${n.id}">${state.canMessage ? '用 AI 起大纲' : '复制大纲提示'}</button>
                  <button class="fr-act" data-open-url="${esc(n.url)}">原帖 ↗</button>
                  <button class="fr-act hot" data-vault-del="${n.id}">删除</button>
                </div>
              </div>
            `).join('')}</div>`}
      </div>
    </section>
  `;
}

function renderSettings(): string {
  const s = state.settings || {};
  return `
    <section class="fr-blk">
      <div class="fr-sbody">
        <div class="fr-top">
          <div>
            <div class="fr-eyebrow">ENGINE & KEYS</div>
            <h2>本地抓取引擎与设置</h2>
            <div class="fr-meta">密钥仅保存在本机插件目录（0600 权限），不上传云端。数据目录：${esc(s.data_dir || '')}</div>
          </div>
          <button class="fr-act" data-action="check_balance">刷新余额</button>
        </div>

        <form class="fr-form" id="frSettingsForm">
          <div class="fr-field">
            <label>全网多源监测信源开关（免费公开接口为主，可按需勾选）</label>
            <div class="fr-src-grid">
              <label class="fr-src-opt"><input type="checkbox" id="cfgSrcCnHot" ${s.enabled_sources?.cn_hot !== false ? 'checked' : ''} /> 中文热榜（知乎/微博/B站/虎扑/豆瓣）</label>
              <label class="fr-src-opt"><input type="checkbox" id="cfgSrcHn" ${s.enabled_sources?.hn !== false ? 'checked' : ''} /> Hacker News 科技社区</label>
              <label class="fr-src-opt"><input type="checkbox" id="cfgSrcReddit" ${s.enabled_sources?.reddit !== false ? 'checked' : ''} /> Reddit 高讨论版块</label>
              <label class="fr-src-opt"><input type="checkbox" id="cfgSrcNews" ${s.enabled_sources?.news_rss !== false ? 'checked' : ''} /> 全球主流新闻 & 自定义 RSS</label>
              <label class="fr-src-opt"><input type="checkbox" id="cfgSrcX" ${s.enabled_sources?.x !== false ? 'checked' : ''} /> X 平台观点（复用已抓/同步数据）</label>
            </div>
          </div>
          <div class="fr-field">
            <label>自定义 RSS / Substack 订阅源（每行一条，格式：名称|URL 或直接填 URL）</label>
            <textarea class="fr-input" id="cfgCustomRss" rows="3" placeholder="例如：Stratechery|https://stratechery.com/feed/">${esc((s.custom_rss_feeds || []).map((f: any) => f.name ? `${f.name}|${f.url}` : f.url).join('\n'))}</textarea>
            <small>默认已内置 Google News 中/英头条与科技、BBC、TechCrunch、The Verge、36氪。</small>
          </div>
          <div class="fr-field">
            <label>twitterapi.io API Key ${s.has_twitterapi_key ? `（当前：${esc(s.twitterapi_key_masked)}${s.last_balance_usd != null ? ` · 余额 $${s.last_balance_usd}` : ''}）` : '（未配置）'}</label>
            <input class="fr-input" type="password" id="cfgTwKey" placeholder="${s.has_twitterapi_key ? '留空保持不变，输入新值覆盖' : '填入 twitterapi.io Key 用于本地独立抓 X'}" />
            <small>未配置也可免费采集全网热点，或随时使用「同步现网」拉取 gavinmind.com/front/ 日报。</small>
          </div>
          <div class="fr-field">
            <label>可选：DeepSeek / OpenAI 兼容 API Key ${s.has_deepseek_key ? `（当前：${esc(s.deepseek_key_masked)}）` : '（未配置，默认直接用 Antigravity 对话模型）'}</label>
            <input class="fr-input" type="password" id="cfgDsKey" placeholder="${s.has_deepseek_key ? '留空保持不变，输入新值覆盖' : '留空即可，仅无人值守全自动跑任务时需要'}" />
            <small>日常使用推荐直接点「让 Antigravity 梳理辩论卷宗」，零额外 LLM 费用。</small>
          </div>
          <div class="fr-field">
            <label>LLM Base URL & Model</label>
            <div class="fr-addrow">
              <input class="fr-input" type="text" id="cfgDsUrl" value="${esc(s.deepseek_base_url || 'https://api.deepseek.com')}" />
              <input class="fr-input" type="text" id="cfgDsModel" value="${esc(s.deepseek_model || 'deepseek-chat')}" />
            </div>
          </div>
          <div class="fr-field">
            <label>选题 / 闪念 Markdown 导出根目录</label>
            <input class="fr-input" type="text" id="cfgExportDir" value="${esc(s.export_dir || '')}" />
            <small>会自动在目录下创建 topics/、memos/ 与 posters/ 子目录，可直接指向你的 Obsidian 仓库路径。</small>
          </div>
          <div class="fr-field">
            <label>海报自媒体署名 & 下一期期号</label>
            <div class="fr-addrow">
              <input class="fr-input" type="text" id="cfgPosterBrand" value="${esc(s.poster_brand || '科技漫游Gavin.MindIO')}" placeholder="自媒体署名" />
              <input class="fr-input" type="number" min="1" id="cfgPosterSeq" value="${esc(s.poster_issue_seq || 1)}" style="max-width:110px" />
            </div>
            <small>固定显示在瑞士海报页眉左上角，导出海报后自动递增期号。</small>
          </div>
          <div class="fr-field">
            <label>海报 iCloud 自动同步目录（同步至手机）</label>
            <input class="fr-input" type="text" id="cfgPosterIcloudDir" value="${esc(s.poster_icloud_dir || '')}" />
            <small>${s.poster_icloud_available ? '已检测到本机 iCloud Drive，导出时勾选「自动存 iCloud」即可秒同步到 iPhone「文件」App。' : '当前环境未检测到默认 iCloud Drive 目录，可手动指定任意同步盘路径。'}</small>
          </div>
          <div class="fr-acts">
            <button class="fr-act main" type="submit">保存设置</button>
          </div>
        </form>

        <div class="fr-eyebrow">最近运行日志</div>
        <div class="fr-log">${(s.run_log || []).length ? esc(s.run_log.join('\n')) : '暂无运行记录'}</div>
      </div>
    </section>
  `;
}

function renderPosterModal(): string {
  const d = state.posterDraft;
  if (!d) return '';
  const s = state.settings || {};
  const icloudDir = String(s.poster_icloud_dir || '');
  const icloudShort = icloudDir.includes('com~apple~CloudDocs')
    ? `iCloud 云盘 / ${icloudDir.split('com~apple~CloudDocs/')[1] || '科技漫游-每日观点海报'}`
    : icloudDir || '未设置';
  const res = state.posterLastResult;

  return `
    <div class="fr-modal-backdrop" id="frPosterBackdrop">
      <div class="fr-modal" role="dialog" aria-label="生成观点海报">
        <div class="fr-modal-hd">
          <div>
            <div class="fr-eyebrow">SWISS POSTER STUDIO · 3:4 (2160×2880)</div>
            <h3>纯白瑞士观点海报</h3>
          </div>
          <button class="fr-act" id="frPosterClose">关闭 ✕</button>
        </div>

        <div class="fr-modal-body">
          <div class="fr-poster-stage">
            <canvas id="frPosterCanvas" class="fr-poster-canvas"></canvas>
            <div class="fr-poster-hint">3:4 竖图 · 适配抖音图文 / 小红书 / 公众号小绿书 / X</div>
          </div>

          <div class="fr-poster-ctrl">
            <div class="fr-poster-exportbox">
              <label class="fr-poster-check">
                <input type="checkbox" id="frPosterIcloud" ${state.posterSaveIcloud ? 'checked' : ''} />
                <span>
                  <b>自动存 iCloud（同步到手机）</b>
                  <small>${esc(icloudShort)}</small>
                </span>
              </label>

              <div class="fr-poster-btns">
                <button class="fr-act main" id="frPosterExportBtn" ${state.posterExporting ? 'disabled' : ''}>
                  ${state.posterExporting ? '正在导出高清图…' : '导出高清海报 PNG'}
                </button>
                <button class="fr-act" id="frPosterCopyCap">复制发帖配文</button>
              </div>

              ${res ? `
                <div class="fr-poster-res${res.icloud_error ? ' warn' : ''}">
                  <div><b>已导出：</b>${esc(res.filename)}</div>
                  ${res.icloud_path ? `<div>✓ 已同步至 iCloud，手机「文件」App 可直接下载发布</div>` : ''}
                  ${res.icloud_error ? `<div>⚠ iCloud 同步失败：${esc(res.icloud_error)}</div>` : ''}
                  <div class="fr-poster-path">本地归档：${esc(res.local_path)}</div>
                </div>
              ` : ''}
            </div>

            <div class="fr-poster-row2">
              <div class="fr-pfield">
                <label>版式密度</label>
                <div class="fr-pseg">
                  <button type="button" data-p-density="standard" class="${d.density === 'standard' ? 'on' : ''}">标准（3条）</button>
                  <button type="button" data-p-density="airy" class="${d.density === 'airy' ? 'on' : ''}">留白（2条）</button>
                </div>
              </div>
              <div class="fr-pfield">
                <label>瑞士双色</label>
                <div class="fr-pseg">
                  <button type="button" data-p-accent="swiss-red" class="${d.accent === 'swiss-red' ? 'on' : ''}">瑞士红黑</button>
                  <button type="button" data-p-accent="cobalt-crimson" class="${d.accent === 'cobalt-crimson' ? 'on' : ''}">冷蓝砖红</button>
                </div>
              </div>
            </div>

            <div class="fr-poster-row2">
              <div class="fr-pfield">
                <label>期号</label>
                <input class="fr-input" id="fpIssue" value="${esc(d.issueNo)}" />
              </div>
              <div class="fr-pfield">
                <label>话题标签</label>
                <input class="fr-input" id="fpTopic" value="${esc(d.topic)}" />
              </div>
            </div>

            <div class="fr-pfield">
              <label>主论点（建议 ≤28 字）</label>
              <input class="fr-input" id="fpClaim" value="${esc(d.claim)}" />
            </div>

            <div class="fr-pfield">
              <label>完整阐释（建议 60–95 字）</label>
              <textarea class="fr-input fr-ptarea" id="fpExp" rows="3">${esc(d.explanation)}</textarea>
            </div>

            <div class="fr-pfield">
              <label>争议焦点</label>
              <input class="fr-input" id="fpCrux" value="${esc(d.crux)}" />
            </div>

            <div class="fr-pfield">
              <label>正方要点（每行格式：关键词：一句话解释）</label>
              <textarea class="fr-input fr-ptarea" id="fpPro" rows="3">${esc(serializePointsText(d.proPoints))}</textarea>
            </div>

            <div class="fr-pfield">
              <label>反方要点（每行格式：关键词：一句话解释）</label>
              <textarea class="fr-input fr-ptarea" id="fpCon" rows="3">${esc(serializePointsText(d.conPoints))}</textarea>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function render() {
  let content = '';
  if (state.view === 'issues') content = renderIssues();
  else if (state.view === 'home') content = renderHome();
  else if (state.view === 'accounts') content = renderAccounts();
  else if (state.view === 'vault') content = renderVault();
  else content = renderSettings();

  rootEl.innerHTML = `<div class="fr-wrap">${renderHeader()}${content}</div>${renderPosterModal()}`;
  bindEvents();
  if (state.posterDraft) {
    const canvas = document.getElementById('frPosterCanvas') as HTMLCanvasElement | null;
    if (canvas) renderSwissPoster(canvas, state.posterDraft);
    bindPosterModalEvents();
  }
}

/* ------------------------------------------------------------------ Event Handlers */

function bindEvents() {
  // Navigation
  rootEl.querySelectorAll<HTMLElement>('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = btn.dataset.nav as ViewMode;
      state.view = next;
      render();
      try {
        if (next === 'accounts') {
          const res = await callServer('app_load_accounts');
          state.accounts = res.accounts || [];
          state.suggestions = res.suggestions || [];
          state.accountsCount = state.accounts.length;
        } else if (next === 'vault') {
          const res = await callServer('app_load_vault');
          state.notes = res.notes || [];
          if (res.vaultCounts) state.vaultCounts = res.vaultCounts;
        } else if (next === 'settings') {
          state.settings = await callServer('app_get_settings', { check_balance: true });
        } else if (next === 'home' || next === 'issues') {
          const res = await callServer('app_load_day', { day: state.day, view: next });
          applyPayload(res);
        }
        render();
      } catch (e: any) {
        toast(e.message || '加载失败');
      }
    });
  });

  // External links
  rootEl.querySelectorAll<HTMLElement>('[data-open-url]').forEach((el) => {
    el.addEventListener('click', () => openExternal(el.dataset.openUrl || ''));
  });

  // Date switch & calendar
  rootEl.querySelectorAll<HTMLElement>('[data-day]').forEach((el) => {
    el.addEventListener('click', async () => {
      const d = el.dataset.day || '';
      if (!d) return;
      const keepView = state.view === 'home' ? 'home' : 'issues';
      state.busyMsg = `加载 ${d}…`;
      render();
      try {
        const res = await callServer('app_load_day', { day: d, view: keepView });
        state.busyMsg = '';
        state.topic = '';
        state.issueCat = '';
        applyPayload(res);
        render();
      } catch (e: any) {
        state.busyMsg = '';
        toast(e.message);
        render();
      }
    });
  });

  const cal = document.getElementById('frCal') as HTMLInputElement | null;
  if (cal) {
    cal.addEventListener('change', async () => {
      if (!cal.value) return;
      state.busyMsg = `加载 ${cal.value}…`;
      render();
      try {
        let res = await callServer('app_load_day', { day: cal.value });
        if (!res.dayRow) {
          state.busyMsg = `尝试同步现网 ${cal.value}…`;
          render();
          const synced = await callServer('app_sync_live', { day: cal.value });
          if (synced.payload) res = synced.payload;
        }
        state.busyMsg = '';
        applyPayload(res);
        render();
      } catch (e: any) {
        state.busyMsg = '';
        toast(e.message);
        render();
      }
    });
  }

  // Filters & topics
  rootEl.querySelectorAll<HTMLElement>('[data-grp]').forEach((b) => {
    b.addEventListener('click', () => { state.grp = b.dataset.grp || ''; render(); });
  });
  rootEl.querySelectorAll<HTMLElement>('[data-sort]').forEach((b) => {
    b.addEventListener('click', () => { state.sort = (b.dataset.sort as any) || 'score'; render(); });
  });
  rootEl.querySelectorAll<HTMLElement>('[data-lane]').forEach((b) => {
    b.addEventListener('click', () => {
      const l = b.dataset.lane || '';
      state.lane = state.lane === l ? '' : l;
      render();
    });
  });
  rootEl.querySelectorAll<HTMLElement>('[data-unused]').forEach((b) => {
    b.addEventListener('click', () => { state.unused = !state.unused; render(); });
  });
  rootEl.querySelectorAll<HTMLElement>('[data-topic]').forEach((b) => {
    b.addEventListener('click', () => {
      const t = b.dataset.topic || '';
      state.topic = state.topic === t ? '' : t;
      render();
    });
  });

  // Card expand/collapse
  rootEl.querySelectorAll<HTMLElement>('[data-toggle-card]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = Number(b.dataset.toggleCard);
      if (state.openIds.has(id)) state.openIds.delete(id);
      else state.openIds.add(id);
      render();
    });
  });

  // Card actions
  rootEl.querySelectorAll<HTMLElement>('[data-card-act]').forEach((b) => {
    b.addEventListener('click', async () => {
      const id = Number(b.dataset.id);
      const act = b.dataset.cardAct || '';
      const item = state.items.find((x) => x.id === id);
      if (!item) return;

      if (act === 'ask_ai') {
        const prompt = `帮我拆解锋面（${item.day}）里这条高争议观点（争议度 ${item.score}），结合我的观点风格给出本土化写作切入和反直觉视角：\n作者：@${item.author}（${item.author_name}）\n论点：「${item.claim_zh}」\n${item.crux ? `争议焦点：${item.crux}（支持 ${item.pro_pct}% / 反对 ${100 - item.pro_pct}%）\n` : ''}原帖：${item.url}`;
        await sendToChat(prompt);
        return;
      }
      if (act === 'attach') {
        const ctx = `【锋面观点 #${item.id} · ${item.day}】@${item.author}（争议度 ${item.score}）：「${item.claim_zh}」\n争议焦点：${item.crux}\n支持(${item.pro_pct}%)：${item.pro_zh}\n反对(${100 - item.pro_pct}%)：${item.con_zh}\n原帖：${item.url}`;
        await attachContext(ctx);
        return;
      }
      if (act === 'poster') {
        state.posterDraft = buildPosterDraftFromItem(item, state.settings);
        state.posterSaveIcloud = state.settings?.poster_icloud_enabled !== false;
        state.posterLastResult = null;
        state.posterExporting = false;
        render();
        return;
      }

      try {
        const res = await callServer('app_item_action', { id, action: act });
        if (act === 'topic') item.saved = Number(item.saved) | 1;
        else if (act === 'memo') item.saved = Number(item.saved) | 2;
        else if (act === 'hide') item.hidden = 1;
        else if (act === 'unhide') item.hidden = 0;
        if (res.vaultCounts) state.vaultCounts = res.vaultCounts;
        toast(res.msg || '已完成');
        render();
      } catch (e: any) {
        toast(e.message || '操作失败');
      }
    });
  });

  // Global Debate Issues (2.0) filters & actions
  rootEl.querySelectorAll<HTMLElement>('[data-icat]').forEach((b) => {
    b.addEventListener('click', () => { state.issueCat = b.dataset.icat || ''; render(); });
  });
  rootEl.querySelectorAll<HTMLElement>('[data-isort]').forEach((b) => {
    b.addEventListener('click', () => { state.issueSort = (b.dataset.isort as 'controversy' | 'heat') || 'controversy'; render(); });
  });
  rootEl.querySelectorAll<HTMLElement>('[data-issue-toggle]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = Number(b.dataset.issueToggle);
      if (state.openIssueIds.has(id)) state.openIssueIds.delete(id);
      else state.openIssueIds.add(id);
      render();
    });
  });
  rootEl.querySelectorAll<HTMLElement>('[data-issue-act]').forEach((b) => {
    b.addEventListener('click', async () => {
      const id = Number(b.dataset.id);
      const act = b.dataset.issueAct || '';
      const iss = state.issues.find((x) => x.id === id);
      if (!iss) return;
      try {
        const res = await callServer('app_issue_action', { id, action: act });
        if (act === 'topic') iss.saved = Number(iss.saved) | 1;
        else if (act === 'memo') iss.saved = Number(iss.saved) | 2;
        else if (act === 'hide') iss.hidden = 1;
        else if (act === 'unhide') iss.hidden = 0;
        if (res.vaultCounts) state.vaultCounts = res.vaultCounts;
        toast(res.msg || '已完成');
        render();
      } catch (e: any) {
        toast(e.message || '操作失败');
      }
    });
  });
  rootEl.querySelectorAll<HTMLElement>('[data-issue-poster]').forEach((b) => {
    b.addEventListener('click', () => {
      const id = Number(b.dataset.issuePoster);
      const iss = state.issues.find((x) => x.id === id);
      if (!iss) return;
      state.posterDraft = buildPosterDraftFromIssue(iss, state.settings);
      state.posterSaveIcloud = Boolean(state.settings?.poster_icloud_enabled);
      state.posterLastResult = null;
      render();
    });
  });
  rootEl.querySelectorAll<HTMLElement>('[data-issue-ask]').forEach((b) => {
    b.addEventListener('click', async () => {
      const id = Number(b.dataset.issueAsk);
      const iss = state.issues.find((x) => x.id === id);
      if (!iss) return;
      await sendToChat(
        `请帮我深度拆解今日锋面全网争议议题「${iss.title}」（争议度 ${iss.controversy_score}，覆盖 ${iss.platforms.join('/')}）：\n` +
        `核心辩题：${iss.debate_motion}\n` +
        `请基于辩论卷宗，给我一份更有锋芒、逻辑闭环、适合公众号/视频口播的完整观点脚本或长文大纲。`
      );
    });
  });

  // Sync / Fetch / AI Process buttons
  rootEl.querySelectorAll<HTMLElement>('[data-action]').forEach((b) => {
    b.addEventListener('click', async () => {
      const action = b.dataset.action;
      if (action === 'fetch_multi') {
        state.busyMsg = '正在并发采集全网多源热点（知乎/微博/B站/虎扑/HN/Reddit/主流新闻/X）…';
        render();
        try {
          const runLlm = Boolean(state.settings?.has_deepseek_key);
          const res = await callServer('app_fetch_multi_source', { day: state.today || state.day, run_llm: runLlm });
          state.busyMsg = '';
          if (res.payload) applyPayload(res.payload);
          toast(res.msg || '全网采集完成');
          render();
        } catch (e: any) {
          state.busyMsg = '';
          toast(e.message || '采集失败');
          render();
        }
      } else if (action === 'ai_cluster_issues') {
        await sendToChat(
          `请调用 get_pending_signals 读取 ${state.day} 的全网多源热点信号，严格按「争议程度 × 热度 × 立场撕裂度」筛选出今日最具争议的 Top 6-8 个跨平台议题，以【辩论交锋风】（完整事件脉络、正反完整论证链、回合式互相质询、第三视角破局、创作者弹药库）调用 submit_issue_dossiers 写回，并刷新全网争议榜。`
        );
      } else if (action === 'sync_live') {
        state.busyMsg = '正在同步 gavinmind.com/front/…';
        render();
        try {
          const res = await callServer('app_sync_live', { days_count: 4 });
          state.busyMsg = '';
          if (res.payload) applyPayload(res.payload);
          if (state.view === 'accounts') {
            const accRes = await callServer('app_load_accounts');
            state.accounts = accRes.accounts || [];
            state.suggestions = accRes.suggestions || [];
            state.accountsCount = state.accounts.length;
          }
          toast(res.msg || '同步完成');
          render();
        } catch (e: any) {
          state.busyMsg = '';
          toast(e.message || '同步失败');
          render();
        }
      } else if (action === 'fetch_local') {
        state.busyMsg = '正在通过 twitterapi.io 抓取并计算争议度…';
        render();
        try {
          const runLlm = Boolean(state.settings?.has_deepseek_key);
          const res = await callServer('app_run_fetch', { day: state.today || state.day, run_llm: runLlm });
          state.busyMsg = '';
          if (res.payload) applyPayload(res.payload);
          toast(res.msg || '抓取完成');
          render();
        } catch (e: any) {
          state.busyMsg = '';
          toast(e.message || '抓取失败');
          render();
        }
      } else if (action === 'ai_process') {
        await sendToChat(`请用 opinion-front 工具把 ${state.day} 的锋面待处理队列（待筛 ${state.pending.raw_pending} 条、待深读 ${state.pending.deep_pending} 条）完成观点筛选、争议焦点深读和今日要点总结，并刷新锋面视图。`);
      } else if (action === 'toggle_bulk') {
        state.bulkMode = !state.bulkMode;
        render();
      } else if (action === 'check_balance') {
        try {
          state.settings = await callServer('app_get_settings', { check_balance: true });
          toast('已刷新状态与余额');
          render();
        } catch (e: any) {
          toast(e.message);
        }
      }
    });
  });

  // Accounts tab & CRUD
  rootEl.querySelectorAll<HTMLElement>('[data-acc-tab]').forEach((b) => {
    b.addEventListener('click', () => { state.accountTab = b.dataset.accTab || 'tech'; render(); });
  });

  const addForm = document.getElementById('frAddForm');
  if (addForm) {
    addForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const inp = document.getElementById('frAddInput') as HTMLInputElement | HTMLTextAreaElement;
      const grp = document.getElementById('frAddGrp') as HTMLSelectElement;
      if (!inp?.value.trim()) return;
      try {
        const res = await callServer('app_accounts_action', {
          action: 'add',
          handles: inp.value,
          grp: grp.value,
        });
        state.accounts = res.accounts || [];
        state.suggestions = res.suggestions || [];
        state.accountsCount = state.accounts.length;
        state.accountTab = grp.value;
        toast(res.msg || '已加入');
        render();
      } catch (err: any) {
        toast(err.message);
      }
    });
  }

  rootEl.querySelectorAll<HTMLSelectElement>('[data-acc-move]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      const id = Number(sel.dataset.accMove);
      try {
        const res = await callServer('app_accounts_action', { action: 'move', id, grp: sel.value });
        state.accounts = res.accounts || [];
        toast(res.msg || '已换组');
        render();
      } catch (err: any) {
        toast(err.message);
      }
    });
  });

  rootEl.querySelectorAll<HTMLElement>('[data-acc-remove]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.dataset.armed !== '1') {
        btn.dataset.armed = '1';
        btn.textContent = '确认';
        window.setTimeout(() => { btn.dataset.armed = ''; btn.textContent = '×'; }, 3000);
        return;
      }
      const id = Number(btn.dataset.accRemove);
      try {
        const res = await callServer('app_accounts_action', { action: 'remove', id });
        state.accounts = res.accounts || [];
        state.accountsCount = state.accounts.length;
        toast(res.msg || '已移出');
        render();
      } catch (err: any) {
        toast(err.message);
      }
    });
  });

  rootEl.querySelectorAll<HTMLElement>('[data-suggest-add]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const handle = btn.dataset.suggestAdd || '';
      try {
        const res = await callServer('app_accounts_action', { action: 'add', handles: handle, grp: 'tech' });
        state.accounts = res.accounts || [];
        state.suggestions = res.suggestions || [];
        state.accountsCount = state.accounts.length;
        toast(`已加入 @${handle}（科技/AI）`);
        render();
      } catch (err: any) {
        toast(err.message);
      }
    });
  });

  // Vault filters & actions
  rootEl.querySelectorAll<HTMLElement>('[data-vault-kind]').forEach((b) => {
    b.addEventListener('click', () => { state.vaultKind = b.dataset.vaultKind || ''; render(); });
  });

  rootEl.querySelectorAll<HTMLElement>('[data-vault-write]').forEach((b) => {
    b.addEventListener('click', async () => {
      const id = Number(b.dataset.vaultWrite);
      const note = state.notes.find((n) => n.id === id);
      if (!note) return;
      await sendToChat(`请基于我收藏的这条锋面选题，帮我起一个有观点冲突感和本土案例的文章/视频大纲：\n\n${note.content}`);
    });
  });

  rootEl.querySelectorAll<HTMLElement>('[data-vault-del]').forEach((b) => {
    b.addEventListener('click', async () => {
      const id = Number(b.dataset.vaultDel);
      try {
        const res = await callServer('app_delete_note', { id });
        state.notes = res.notes || [];
        if (res.vaultCounts) state.vaultCounts = res.vaultCounts;
        toast(res.msg || '已删除');
        render();
      } catch (err: any) {
        toast(err.message);
      }
    });
  });

  // Settings form
  const cfgForm = document.getElementById('frSettingsForm');
  if (cfgForm) {
    cfgForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const tw = (document.getElementById('cfgTwKey') as HTMLInputElement)?.value || '';
      const ds = (document.getElementById('cfgDsKey') as HTMLInputElement)?.value || '';
      const dsUrl = (document.getElementById('cfgDsUrl') as HTMLInputElement)?.value || '';
      const dsModel = (document.getElementById('cfgDsModel') as HTMLInputElement)?.value || '';
      const exp = (document.getElementById('cfgExportDir') as HTMLInputElement)?.value || '';
      const posterBrand = (document.getElementById('cfgPosterBrand') as HTMLInputElement)?.value || '';
      const posterSeq = Number((document.getElementById('cfgPosterSeq') as HTMLInputElement)?.value || 1);
      const posterIcloudDir = (document.getElementById('cfgPosterIcloudDir') as HTMLInputElement)?.value || '';
      const enabledSources = {
        cn_hot: Boolean((document.getElementById('cfgSrcCnHot') as HTMLInputElement)?.checked),
        hn: Boolean((document.getElementById('cfgSrcHn') as HTMLInputElement)?.checked),
        reddit: Boolean((document.getElementById('cfgSrcReddit') as HTMLInputElement)?.checked),
        news_rss: Boolean((document.getElementById('cfgSrcNews') as HTMLInputElement)?.checked),
        x: Boolean((document.getElementById('cfgSrcX') as HTMLInputElement)?.checked),
      };
      const rawRss = (document.getElementById('cfgCustomRss') as HTMLTextAreaElement)?.value || '';
      const customRssFeeds = rawRss
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const parts = line.split('|');
          if (parts.length >= 2) return { name: parts[0].trim(), url: parts.slice(1).join('|').trim() };
          return { name: '', url: line };
        })
        .filter((f) => /^https?:\/\//i.test(f.url));
      try {
        const res = await callServer('app_save_settings', {
          twitterapi_key: tw ? tw : '__UNCHANGED__',
          deepseek_key: ds ? ds : '__UNCHANGED__',
          deepseek_base_url: dsUrl,
          deepseek_model: dsModel,
          export_dir: exp,
          poster_brand: posterBrand,
          poster_issue_seq: posterSeq,
          poster_icloud_dir: posterIcloudDir,
          enabled_sources: enabledSources,
          custom_rss_feeds: customRssFeeds,
        });
        state.settings = res.settings;
        toast(res.msg || '设置已保存');
        render();
      } catch (err: any) {
        toast(err.message);
      }
    });
  }
}

function bindPosterModalEvents() {
  const d = state.posterDraft;
  if (!d) return;

  const redraw = () => {
    const canvas = document.getElementById('frPosterCanvas') as HTMLCanvasElement | null;
    if (canvas && state.posterDraft) renderSwissPoster(canvas, state.posterDraft);
  };

  document.getElementById('frPosterClose')?.addEventListener('click', () => {
    state.posterDraft = null;
    state.posterLastResult = null;
    render();
  });

  document.getElementById('frPosterBackdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
      state.posterDraft = null;
      state.posterLastResult = null;
      render();
    }
  });

  document.getElementById('frPosterIcloud')?.addEventListener('change', (e) => {
    state.posterSaveIcloud = (e.target as HTMLInputElement).checked;
  });

  document.querySelectorAll<HTMLElement>('[data-p-density]').forEach((btn) => {
    btn.addEventListener('click', () => {
      d.density = btn.dataset.pDensity as PosterDensity;
      render();
    });
  });

  document.querySelectorAll<HTMLElement>('[data-p-accent]').forEach((btn) => {
    btn.addEventListener('click', () => {
      d.accent = btn.dataset.pAccent as PosterAccent;
      render();
    });
  });

  const bindInput = (id: string, onVal: (v: string) => void) => {
    document.getElementById(id)?.addEventListener('input', (e) => {
      onVal((e.target as HTMLInputElement | HTMLTextAreaElement).value);
      redraw();
    });
  };

  bindInput('fpIssue', (v) => { d.issueNo = v.trim() || 'NO.001'; });
  bindInput('fpTopic', (v) => { d.topic = v.trim(); });
  bindInput('fpClaim', (v) => { d.claim = v; });
  bindInput('fpExp', (v) => { d.explanation = v; });
  bindInput('fpCrux', (v) => { d.crux = v; });
  bindInput('fpPro', (v) => { d.proPoints = parsePointsText(v, '支持理由'); });
  bindInput('fpCon', (v) => { d.conPoints = parsePointsText(v, '反驳观点'); });

  document.getElementById('frPosterCopyCap')?.addEventListener('click', async () => {
    const caption = buildSocialCaption(d);
    try {
      await navigator.clipboard.writeText(caption);
      toast('已复制发帖配文');
    } catch {
      toast('复制失败，请手动复制');
    }
  });

  document.getElementById('frPosterExportBtn')?.addEventListener('click', async () => {
    const canvas = document.getElementById('frPosterCanvas') as HTMLCanvasElement | null;
    if (!canvas || state.posterExporting) return;
    renderSwissPoster(canvas, d);
    const dataUrl = canvas.toDataURL('image/png');
    state.posterExporting = true;
    render();
    try {
      const res = await callServer('app_save_poster', {
        day: d.day.replace(/\./g, '-'),
        author: d.authorHandle.replace(/^@/, ''),
        issue_no: d.issueNo,
        brand: d.brand,
        png_base64: dataUrl,
        save_to_icloud: state.posterSaveIcloud,
        icloud_dir: state.settings?.poster_icloud_dir || '',
        increment_issue: true,
      });
      if (res.settings) state.settings = res.settings;
      state.posterLastResult = {
        filename: res.filename || '',
        local_path: res.local_path || '',
        icloud_path: res.icloud_path || '',
        icloud_error: res.icloud_error || '',
      };
      toast(res.msg || '海报导出成功');
    } catch (err: any) {
      toast(err.message || '导出失败');
    } finally {
      state.posterExporting = false;
      render();
    }
  });
}

/* ------------------------------------------------------------------ MCP App Bootstrap */

// Register handlers BEFORE connect() so no notification is missed
app.ontoolinput = ({ arguments: args }: any) => {
  if (args?.view) state.view = args.view;
  if (args?.day) state.day = args.day;
};

app.ontoolresult = (result: any) => {
  if (result?.structuredContent) {
    applyPayload(result.structuredContent);
    render();
  }
};

app.onhostcontextchanged = (ctx: any) => {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function init() {
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

  const caps: any = app.getHostCapabilities() || {};
  state.canMessage = Boolean(caps.message);
  state.canContext = Boolean(caps.updateModelContext);
  state.canOpenLink = Boolean(caps.openLinks);

  // If no tool result arrived yet (e.g. reopened or fast load), pull current day directly
  if (!state.day) {
    try {
      const res = await callServer('app_load_day', {});
      applyPayload(res);
    } catch {
      // wait for ontoolresult
    }
  }
  render();
}

init();
