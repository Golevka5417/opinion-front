#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FrontDB, GROUPS, ISSUE_CATEGORIES, todayStr } from '../src/db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const dataDir = process.env.OPINION_FRONT_DATA_DIR || path.join(ROOT, 'data');
const outFile = process.argv[2] || path.join(ROOT, 'web', 'index.html');

const db = new FrontDB(dataDir);
const daysList = db.listDays(14);
const day = process.env.OPINION_FRONT_DAY || daysList[0]?.day || todayStr();
const dayRow = db.getDayRow(day);
const issues = db.getIssuesByDay(day, { includeHidden: false, limit: 40 });
const items = db.getItemsByDay(day, { includeHidden: false, minStage: 2, limit: 60 });
const signalCounts = db.getSignalCounts(day);

const baseCss = fs.readFileSync(path.join(ROOT, 'src', 'ui', 'styles.css'), 'utf8');

const payload = {
  day,
  generatedAt: new Date().toISOString(),
  dayRow,
  signalCounts,
  issues,
  items,
  groups: GROUPS,
  issueCategories: ISSUE_CATEGORIES,
};

const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');

const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>锋面 2.0 · 全网争议雷达 × 辩论交锋卷宗 (${day})</title>
  <style>
${baseCss}
/* Standalone Web Edition enhancements */
body { background: var(--fr-bg); min-height: 100vh; }
.fr-wrap { max-width: 960px; margin: 0 auto; padding: 18px 16px 64px; }
.fr-search { width: 100%; max-width: 260px; padding: 5px 10px; border: 1.5px solid var(--fr-line); background: var(--fr-bg); color: var(--fr-ink); font-size: 12.5px; }
.fr-web-ft { margin-top: 24px; text-align: center; font-size: 12px; color: var(--fr-mute); font-family: var(--fr-mono); }
.fr-toast { position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%); background: #111; color: #fff; padding: 8px 16px; font-size: 12.5px; border: 1.5px solid #111; z-index: 9999; }
  </style>
</head>
<body>
  <div id="app" class="fr"></div>
  <div id="frToast" class="fr-toast" hidden></div>
  <script>
const DATA = ${safeJson};
const state = {
  view: DATA.issues.length ? 'issues' : 'home',
  issueCat: '',
  issueSort: 'controversy',
  openIssues: new Set(DATA.issues.slice(0, 2).map((x) => x.id)),
  grp: '',
  sort: 'score',
  openItems: new Set(DATA.items.slice(0, 2).map((x) => x.id)),
  q: '',
};

const rootEl = document.getElementById('app');
const toastEl = document.getElementById('frToast');
let toastTimer;

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtDate(day) {
  if (!day || !/^\\d{4}-\\d{2}-\\d{2}$/.test(day)) return day || '今日';
  const [y, m, d] = day.split('-').map(Number);
  const wd = ['日', '一', '二', '三', '四', '五', '六'][new Date(y, m - 1, d).getDay()];
  return m + ' 月 ' + d + ' 日 · 周' + wd;
}

function issueToMarkdown(iss) {
  const args = (arr) => (arr || []).map((a, i) => (i + 1) + '. **' + a.point + '**：' + a.reasoning + (a.premise ? '\\n   - 隐含前提：' + a.premise : '')).join('\\n');
  const cross = (iss.cross_exam || []).map((r, i) => '### 回合 ' + (i + 1) + '：' + r.round_title + '\\n- 质询：' + r.challenge + '\\n- 反击：' + r.rebuttal).join('\\n\\n');
  return [
    '# ' + iss.title,
    '',
    '> ' + iss.hook,
    '',
    '**核心辩题**：' + iss.debate_motion,
    '',
    '## 事件脉络\\n' + iss.background,
    '',
    '## 正方立论（' + iss.pro_pct + '%）\\n**' + (iss.pro_case?.stance || '') + '**\\n' + args(iss.pro_case?.arguments),
    '',
    '## 反方立论（' + (100 - iss.pro_pct) + '%）\\n**' + (iss.con_case?.stance || '') + '**\\n' + args(iss.con_case?.arguments),
    cross ? '\\n## 回合式互相质询\\n' + cross : '',
    iss.third_view ? '\\n## 第三视角\\n' + iss.third_view : '',
    iss.creator_kit?.quote ? '\\n> 金句：「' + iss.creator_kit.quote + '」' : '',
  ].filter(Boolean).join('\\n');
}

function renderIssueCard(iss) {
  const isOpen = state.openIssues.has(iss.id);
  const pp = Number(iss.pro_pct ?? 50);
  const cp = 100 - pp;
  const platforms = Array.isArray(iss.platforms) ? iss.platforms : [];

  const renderSide = (side, label, data) => {
    const args = data?.arguments || [];
    const voices = data?.voices || [];
    return \`
      <div class="fr-camp fr-dcamp \${side}">
        <h4>\${esc(label)}</h4>
        \${data?.stance ? \`<div class="fr-dstance">\${esc(data.stance)}</div>\` : ''}
        <ol class="fr-dargs">
          \${args.map((a) => \`
            <li>
              <div class="fr-darg-pt"><b>\${esc(a.point)}</b></div>
              <p class="fr-darg-rs">\${esc(a.reasoning)}</p>
              \${a.premise ? \`<div class="fr-darg-pr"><span>隐含前提</span>\${esc(a.premise)}</div>\` : ''}
            </li>
          \`).join('')}
        </ol>
        \${voices.length ? \`<div class="fr-dvoices">\${voices.map((v) => \`
          <div class="fr-voice"><b>[\${esc(v.platform || '全网')} · \${esc(v.author || '热评')}]</b> “\${esc(v.quote)}” \${v.url ? \`<a class="fr-link-inline" href="\${esc(v.url)}" target="_blank" rel="noopener">原链 ↗</a>\` : ''}</div>
        \`).join('')}</div>\` : ''}
      </div>
    \`;
  };

  return \`
    <article class="fr-op fr-issue\${isOpen ? ' is-open' : ''}">
      <div class="fr-score\${iss.controversy_score < 85 ? ' w' : ''}">
        <b>\${iss.controversy_score}</b>
        <span>争议度</span>
        <em class="fr-heat-mini">热 \${iss.heat_score}</em>
      </div>
      <div class="fr-opb">
        <div class="fr-who">
          <span class="fr-pill cold">\${esc(iss.category_label)}</span>
          \${platforms.map((pl) => \`<span class="fr-pill g">\${esc(pl)}</span>\`).join('')}
        </div>
        <h3 class="fr-issue-title">\${esc(iss.title)}</h3>
        \${iss.hook ? \`<div class="fr-issue-hook">\${esc(iss.hook)}</div>\` : ''}
        <div class="fr-crux-q fr-crux-q--motion">
          <span>核心辩题</span>\${esc(iss.debate_motion)}
          <em>正方 \${pp}% · 反方 \${cp}%</em>
        </div>

        <div class="fr-more fr-dossier">
          <div class="fr-dctx">
            <div class="fr-dsec-hd"><span>CONTEXT</span>完整事件脉络</div>
            <p>\${esc(iss.background)}</p>
          </div>

          <div class="fr-crux">
            <div class="fr-crux-bar"><em style="width:\${pp}%"></em><b>正方 \${pp}%</b><i>反方 \${cp}%</i></div>
            <div class="fr-camps fr-camps--debate">
              \${renderSide('pro', '正方完整立论', iss.pro_case)}
              \${renderSide('con', '反方完整立论', iss.con_case)}
            </div>
          </div>

          \${(iss.cross_exam || []).length ? \`
            <div class="fr-cross">
              <div class="fr-dsec-hd"><span>CROSS-EXAMINATION</span>回合式互相质询</div>
              <div class="fr-cross-list">
                \${iss.cross_exam.map((r, idx) => \`
                  <div class="fr-cross-round">
                    <div class="fr-cross-title">ROUND \${idx + 1} · \${esc(r.round_title)}</div>
                    <div class="fr-cross-q"><b>质询</b><p>\${esc(r.challenge)}</p></div>
                    <div class="fr-cross-a"><b>反击</b><p>\${esc(r.rebuttal)}</p></div>
                  </div>
                \`).join('')}
              </div>
            </div>
          \` : ''}

          \${iss.third_view ? \`
            <div class="fr-third">
              <div class="fr-dsec-hd"><span>THIRD PERSPECTIVE</span>第三视角 · 破局洞察</div>
              <p>\${esc(iss.third_view)}</p>
            </div>
          \` : ''}

          \${iss.creator_kit ? \`
            <div class="fr-angle">
              <h4>创作者弹药库</h4>
              \${iss.creator_kit.opening_script ? \`<div class="fr-dopen"><b>开场白参考：</b>\${esc(iss.creator_kit.opening_script)}</div>\` : ''}
              <ul>
                \${(iss.creator_kit.angles || []).map((a) => \`<li>\${esc(a)}</li>\`).join('')}
                \${iss.creator_kit.quote ? \`<li>传播金句：「\${esc(iss.creator_kit.quote)}」</li>\` : ''}
              </ul>
            </div>
          \` : ''}

          \${(iss.sources || []).length ? \`
            <div class="fr-dsources">
              <span class="fr-dsources-lbl">聚合信源 (\${iss.sources.length})：</span>
              \${iss.sources.map((s) => \`<a class="fr-src-chip" href="\${esc(s.url)}" target="_blank" rel="noopener">[\${esc(s.platform)}] \${esc(String(s.title || '').slice(0, 32))} ↗</a>\`).join('')}
            </div>
          \` : ''}
        </div>

        <div class="fr-acts">
          <button class="fr-act main" data-issue-toggle="\${iss.id}">\${isOpen ? '收起辩论卷宗' : '展开完整辩论卷宗'}</button>
          <button class="fr-act" data-copy-issue="\${iss.id}">复制 Markdown 卷宗</button>
        </div>
      </div>
    </article>
  \`;
}

function renderItemCard(it) {
  const isOpen = state.openItems.has(it.id);
  const pp = Number(it.pro_pct ?? 50);
  const cp = 100 - pp;
  const cj = it.crux_json || {};
  return \`
    <article class="fr-op\${isOpen ? ' is-open' : ''}">
      <div class="fr-score\${it.score < 85 ? ' w' : ''}"><b>\${it.score}</b><span>争议度</span></div>
      <div class="fr-opb">
        <div class="fr-who">
          <b>\${esc(it.author_name || it.author)}</b>
          <span>@\${esc(it.author)}</span>
          <span class="fr-pill cold">\${esc(DATA.groups[it.grp] || it.grp || '综合')}</span>
          \${it.topic ? \`<span class="fr-pill">\${esc(it.topic)}</span>\` : ''}
        </div>
        <div class="fr-claim">「\${esc(it.claim_zh)}」</div>
        \${it.crux ? \`<div class="fr-crux-q fr-crux-q--mini"><span>争议焦点</span>\${esc(it.crux)}<em>支持 \${pp}% · 反对 \${cp}%</em></div>\` : ''}
        <div class="fr-more">
          <div class="fr-orig">\${esc(it.text_zh || it.text_en)}</div>
          \${(cj.pro?.length || cj.con?.length) ? \`
            <div class="fr-crux">
              <div class="fr-crux-bar"><em style="width:\${pp}%"></em><b>支持 \${pp}%</b><i>反对 \${cp}%</i></div>
              <div class="fr-camps">
                <div class="fr-camp pro"><h4>支持方</h4><ol>\${(cj.pro || []).map((p) => \`<li><b>\${esc(p.k)}</b>：\${esc(p.t)}</li>\`).join('')}</ol></div>
                <div class="fr-camp con"><h4>反对方</h4><ol>\${(cj.con || []).map((p) => \`<li><b>\${esc(p.k)}</b>：\${esc(p.t)}</li>\`).join('')}</ol></div>
              </div>
            </div>
          \` : ''}
        </div>
        <div class="fr-acts">
          <button class="fr-act" data-item-toggle="\${it.id}">\${isOpen ? '收起' : '展开详情'}</button>
          \${it.url ? \`<a class="fr-act" href="\${esc(it.url)}" target="_blank" rel="noopener">原帖 ↗</a>\` : ''}
        </div>
      </div>
    </article>
  \`;
}

function render() {
  const q = state.q.trim().toLowerCase();
  const points = DATA.dayRow?.issue_points || [];
  let body = '';

  if (state.view === 'issues') {
    let list = DATA.issues.filter((i) => {
      if (state.issueCat && i.category !== state.issueCat) return false;
      if (q && !(i.title + i.hook + i.debate_motion + i.background).toLowerCase().includes(q)) return false;
      return true;
    });
    list = [...list].sort((a, b) => state.issueSort === 'heat' ? b.heat_score - a.heat_score : b.controversy_score - a.controversy_score);

    body = \`
      <section class="fr-blk"><div class="fr-sbody">
        <div class="fr-top">
          <div>
            <h2>\${esc(fmtDate(DATA.day))} · 全网争议榜</h2>
            <div class="fr-meta">监测多源信号 \${DATA.signalCounts.signals_total} 条（知乎/微博/B站/虎扑/豆瓣/HN/主流新闻/X）→ 精选辩论交锋卷宗 \${DATA.issues.length} 份</div>
          </div>
          <input class="fr-search" id="frSearch" placeholder="搜索议题 / 关键词…" value="\${esc(state.q)}" />
        </div>
        \${points.length ? \`<div class="fr-brief fr-brief--single"><div class="fr-b1"><h3>今日全网锋面速览</h3><ol>\${points.map((p) => \`<li>\${esc(p)}</li>\`).join('')}</ol></div></div>\` : ''}
        <div class="fr-filters">
          <button class="fr-fbtn\${state.issueCat === '' ? ' on' : ''}" data-icat="">全部 \${DATA.issues.length}</button>
          \${Object.entries(DATA.issueCategories).map(([k, v]) => \`<button class="fr-fbtn\${state.issueCat === k ? ' on' : ''}" data-icat="\${k}">\${esc(v)} \${DATA.issues.filter((i) => i.category === k).length}</button>\`).join('')}
          <div class="fr-sort">
            <button class="fr-fbtn\${state.issueSort === 'controversy' ? ' on' : ''}" data-isort="controversy">按争议度</button>
            <button class="fr-fbtn\${state.issueSort === 'heat' ? ' on' : ''}" data-isort="heat">按全网热度</button>
          </div>
        </div>
        <div class="fr-cards">\${list.map(renderIssueCard).join('') || '<div class="fr-empty"><b>无匹配议题</b></div>'}</div>
      </div></section>
    \`;
  } else {
    let list = DATA.items.filter((i) => {
      if (state.grp && i.grp !== state.grp) return false;
      if (q && !(i.claim_zh + i.text_zh + i.author).toLowerCase().includes(q)) return false;
      return true;
    });
    list = [...list].sort((a, b) => state.sort === 'heat' ? b.heat - a.heat : b.score - a.score);
    body = \`
      <section class="fr-blk"><div class="fr-sbody">
        <div class="fr-top">
          <div>
            <h2>\${esc(fmtDate(DATA.day))} · X 观点流</h2>
            <div class="fr-meta">共 \${DATA.items.length} 条高争议观点（已自动融入全网争议聚类池）</div>
          </div>
          <input class="fr-search" id="frSearch" placeholder="搜索作者 / 观点…" value="\${esc(state.q)}" />
        </div>
        <div class="fr-filters">
          <button class="fr-fbtn\${state.grp === '' ? ' on' : ''}" data-grp="">全部 \${DATA.items.length}</button>
          \${Object.entries(DATA.groups).map(([k, v]) => \`<button class="fr-fbtn\${state.grp === k ? ' on' : ''}" data-grp="\${k}">\${esc(v)} \${DATA.items.filter((i) => i.grp === k).length}</button>\`).join('')}
        </div>
        <div class="fr-cards">\${list.map(renderItemCard).join('') || '<div class="fr-empty"><b>无匹配观点</b></div>'}</div>
      </div></section>
    \`;
  }

  rootEl.innerHTML = \`
    <div class="fr-wrap">
      <header class="fr-blk fr-hero">
        <div class="fr-hero-top">
          <div>
            <div class="fr-eyebrow">OPINION FRONT 2.0 · WEB EDITION · \${esc(DATA.day)}</div>
            <h1>锋面<small>OPINION FRONT</small></h1>
          </div>
          <nav class="fr-nav">
            <button class="fr-navbtn\${state.view === 'issues' ? ' on' : ''}" data-nav="issues">全网争议榜 <span class="fr-badge">\${DATA.issues.length}</span></button>
            <button class="fr-navbtn\${state.view === 'home' ? ' on' : ''}" data-nav="home">X 观点流 <span class="fr-badge">\${DATA.items.length}</span></button>
          </nav>
        </div>
        <p>冷暖气团撞在一起的地方，天气变化最剧烈。每日监测中英文全网最高热度事件、新闻与观点，以争议程度为收录标准，跨平台聚合成「辩论交锋卷宗」。</p>
      </header>
      \${body}
      <footer class="fr-web-ft">锋面 2.0 · 生成于 \${esc(DATA.day)} · 由 Opinion Front 2.0 多源争议引擎驱动</footer>
    </div>
  \`;

  rootEl.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => { state.view = b.dataset.nav; render(); }));
  rootEl.querySelectorAll('[data-icat]').forEach((b) => b.addEventListener('click', () => { state.issueCat = b.dataset.icat; render(); }));
  rootEl.querySelectorAll('[data-isort]').forEach((b) => b.addEventListener('click', () => { state.issueSort = b.dataset.isort; render(); }));
  rootEl.querySelectorAll('[data-grp]').forEach((b) => b.addEventListener('click', () => { state.grp = b.dataset.grp; render(); }));
  rootEl.querySelectorAll('[data-issue-toggle]').forEach((b) => b.addEventListener('click', () => {
    const id = Number(b.dataset.issueToggle);
    state.openIssues.has(id) ? state.openIssues.delete(id) : state.openIssues.add(id);
    render();
  }));
  rootEl.querySelectorAll('[data-item-toggle]').forEach((b) => b.addEventListener('click', () => {
    const id = Number(b.dataset.itemToggle);
    state.openItems.has(id) ? state.openItems.delete(id) : state.openItems.add(id);
    render();
  }));
  rootEl.querySelectorAll('[data-copy-issue]').forEach((b) => b.addEventListener('click', async () => {
    const iss = DATA.issues.find((x) => x.id === Number(b.dataset.copyIssue));
    if (!iss) return;
    try {
      await navigator.clipboard.writeText(issueToMarkdown(iss));
      toast('已复制完整 Markdown 辩论卷宗');
    } catch { toast('复制失败'); }
  }));
  const search = document.getElementById('frSearch');
  if (search) {
    search.addEventListener('input', (e) => {
      state.q = e.target.value;
      const pos = search.selectionStart;
      render();
      const s2 = document.getElementById('frSearch');
      if (s2) { s2.focus(); s2.setSelectionRange(pos, pos); }
    });
  }
}

render();
  </script>
</body>
</html>`;

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html, 'utf8');
console.log(`Exported Web Edition: ${outFile} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB, ${issues.length} issues, ${items.length} X items)`);
