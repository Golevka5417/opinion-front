export type PosterDensity = 'standard' | 'airy';
export type PosterAccent = 'swiss-red' | 'cobalt-crimson';

export interface PosterPoint {
  k: string;
  t: string;
}

export interface PosterDraft {
  itemId: number;
  day: string;
  issueNo: string;
  brand: string;
  topic: string;
  authorHandle: string;
  authorName: string;
  replies: string;
  score: number;
  claim: string;
  explanation: string;
  crux: string;
  proPct: number;
  proPoints: PosterPoint[];
  conPoints: PosterPoint[];
  density: PosterDensity;
  accent: PosterAccent;
}

interface Palette {
  proColor: string;
  proLabelBg: string;
  proLabelText: string;
  conColor: string;
  conLabelBg: string;
  conLabelText: string;
  barPro: string;
  barCon: string;
  scoreColor: string;
}

const PALETTES: Record<PosterAccent, Palette> = {
  'swiss-red': {
    proColor: '#111111',
    proLabelBg: '#111111',
    proLabelText: '#FFFFFF',
    conColor: '#D92D20',
    conLabelBg: '#D92D20',
    conLabelText: '#FFFFFF',
    barPro: '#111111',
    barCon: '#D92D20',
    scoreColor: '#D92D20',
  },
  'cobalt-crimson': {
    proColor: '#1D4ED8',
    proLabelBg: '#1D4ED8',
    proLabelText: '#FFFFFF',
    conColor: '#B91C1C',
    conLabelBg: '#B91C1C',
    conLabelText: '#FFFFFF',
    barPro: '#1D4ED8',
    barCon: '#B91C1C',
    scoreColor: '#0A0A0A',
  },
};

const FONT_SANS = '"Inter", "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif';
const FONT_MONO = '"SF Mono", "JetBrains Mono", "Menlo", ui-monospace, monospace';

const NO_LINE_START = new Set([
  '，', '。', '、', '；', '：', '！', '？', '）', '】', '》', '」', '』', '”', '’',
  ',', '.', ';', ':', '!', '?', ')', ']', '}', '%',
]);

function fmtNum(n: any): string {
  const v = Number(n) || 0;
  return v.toLocaleString('en-US');
}

function cleanText(s: any): string {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function defaultExplanation(item: any): string {
  const zh = cleanText(item.text_zh);
  if (zh && zh.length >= 24) {
    return zh.length > 120 ? `${zh.slice(0, 118)}…` : zh;
  }
  const en = cleanText(item.text_en);
  if (en && en.length >= 24) {
    return en.length > 140 ? `${en.slice(0, 138)}…` : en;
  }
  const claim = cleanText(item.claim_zh);
  const pro = cleanText(item.pro_zh);
  return pro ? `${claim}。${pro}` : claim;
}

function normalizePoints(arr: any, fallbackText: string, fallbackKey: string): PosterPoint[] {
  const out: PosterPoint[] = [];
  if (Array.isArray(arr)) {
    for (const p of arr) {
      if (p && (p.k || p.t)) {
        out.push({ k: cleanText(p.k) || fallbackKey, t: cleanText(p.t) });
      }
    }
  }
  if (out.length === 0 && cleanText(fallbackText)) {
    out.push({ k: fallbackKey, t: cleanText(fallbackText) });
  }
  return out;
}

export function buildPosterDraftFromItem(item: any, settings: any): PosterDraft {
  const seq = Number(settings?.poster_issue_seq) > 0 ? Number(settings.poster_issue_seq) : 1;
  const issueNo = `NO.${String(seq).padStart(3, '0')}`;
  const brand = cleanText(settings?.poster_brand) || '科技漫游Gavin.MindIO';
  const day = String(item.day || '').replace(/-/g, '.');
  let cruxData: any = item.crux_json ?? item.crux_data ?? {};
  if (typeof cruxData === 'string') {
    try {
      cruxData = JSON.parse(cruxData);
    } catch {
      cruxData = {};
    }
  }
  const rawPro = Array.isArray(cruxData?.pro) && cruxData.pro.length > 0 ? cruxData.pro : cruxData?.pro_points;
  const rawCon = Array.isArray(cruxData?.con) && cruxData.con.length > 0 ? cruxData.con : cruxData?.con_points;

  return {
    itemId: Number(item.id) || 0,
    day: day || '2026.11.29',
    issueNo,
    brand,
    topic: cleanText(item.topic) || cleanText(item.grp_label) || '今日热议',
    authorHandle: item.author ? `@${String(item.author).replace(/^@/, '')}` : '',
    authorName: cleanText(item.author_name || item.author),
    replies: fmtNum(item.replies),
    score: Number(item.score) || 0,
    claim: cleanText(item.claim_zh),
    explanation: defaultExplanation(item),
    crux: cleanText(item.crux) || '各方围绕这一观点的核心分歧在哪里？',
    proPct: Math.max(0, Math.min(100, Number(item.pro_pct ?? 50))),
    proPoints: normalizePoints(rawPro, item.pro_zh, '支持理由'),
    conPoints: normalizePoints(rawCon, item.con_zh, '反驳观点'),
    density: 'standard',
    accent: 'swiss-red',
  };
}

export function buildPosterDraftFromIssue(issue: any, settings: any): PosterDraft {
  const seq = Number(settings?.poster_issue_seq) > 0 ? Number(settings.poster_issue_seq) : 1;
  const issueNo = `NO.${String(seq).padStart(3, '0')}`;
  const brand = cleanText(settings?.poster_brand) || '科技漫游Gavin.MindIO';
  const day = String(issue.day || '').replace(/-/g, '.');
  const platforms = Array.isArray(issue.platforms) ? issue.platforms.slice(0, 3).join(' · ') : '全网热议';
  const proArgs = Array.isArray(issue.pro_case?.arguments) ? issue.pro_case.arguments : [];
  const conArgs = Array.isArray(issue.con_case?.arguments) ? issue.con_case.arguments : [];

  const toPoints = (args: any[], fallback: string, fbKey: string): PosterPoint[] => {
    const out = args
      .filter((a) => a && (a.point || a.reasoning))
      .slice(0, 3)
      .map((a) => ({
        k: cleanText(a.point) || fbKey,
        t: cleanText(a.reasoning).slice(0, 48),
      }));
    if (!out.length && cleanText(fallback)) out.push({ k: fbKey, t: cleanText(fallback).slice(0, 48) });
    return out;
  };

  return {
    itemId: Number(issue.id) || 0,
    day: day || '2026.11.29',
    issueNo,
    brand,
    topic: cleanText(issue.category_label) || '全网争议',
    authorHandle: platforms,
    authorName: '全网热议',
    replies: `热度 ${Number(issue.heat_score || 0)}`,
    score: Number(issue.controversy_score) || 0,
    claim: cleanText(issue.creator_kit?.quote || issue.title),
    explanation: cleanText(issue.hook || issue.background).slice(0, 118),
    crux: cleanText(issue.debate_motion || issue.title),
    proPct: Math.max(0, Math.min(100, Number(issue.pro_pct ?? 50))),
    proPoints: toPoints(proArgs, issue.pro_case?.stance || '', '正方立论'),
    conPoints: toPoints(conArgs, issue.con_case?.stance || '', '反方立论'),
    density: 'standard',
    accent: 'swiss-red',
  };
}

export function serializePointsText(points: PosterPoint[]): string {
  return points
    .filter((p) => p.k || p.t)
    .map((p) => `${p.k}：${p.t}`)
    .join('\n');
}

export function parsePointsText(raw: string, fallbackKey: string): PosterPoint[] {
  const lines = String(raw || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.map((line) => {
    const m = line.match(/^([^：:—\-]{1,14})[：:—\-]\s*(.+)$/);
    if (m) return { k: m[1].trim(), t: m[2].trim() };
    return { k: fallbackKey, t: line };
  });
}

export function buildSocialCaption(d: PosterDraft): string {
  const conPct = 100 - d.proPct;
  const tagTopic = d.topic ? `#${d.topic.replace(/\s+/g, '')}` : '#今日观点';
  return [
    `${d.claim}`,
    '',
    `核心争议：${d.crux}`,
    `当前讨论倾向：正方 ${d.proPct}% vs 反方 ${conPct}%`,
    '',
    `你怎么看？欢迎在评论区聊聊你的立场。`,
    '',
    `${tagTopic} #每日争议观点 #科技漫游`,
  ].join('\n');
}

/* ------------------------------------------------------------------ Canvas Text Layout Helpers */

function tokenize(text: string): string[] {
  // Split into CJK single chars and Latin/number tokens so English words don't break mid-word
  const tokens: string[] = [];
  let buf = '';
  for (const ch of text) {
    if (/[A-Za-z0-9@._%+-]/.test(ch)) {
      buf += ch;
    } else {
      if (buf) {
        tokens.push(buf);
        buf = '';
      }
      tokens.push(ch);
    }
  }
  if (buf) tokens.push(buf);
  return tokens;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines?: number): string[] {
  const clean = cleanText(text);
  if (!clean) return [];
  const tokens = tokenize(clean);
  const lines: string[] = [];
  let line = '';

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!line && tok === ' ') continue;
    const candidate = line + tok;
    if (ctx.measureText(candidate).width <= maxWidth || !line) {
      line = candidate;
    } else {
      // Avoid starting a new line with closing punctuation
      if (NO_LINE_START.has(tok)) {
        line += tok;
        continue;
      }
      lines.push(line.trimEnd());
      line = tok === ' ' ? '' : tok;
    }
  }
  if (line.trim()) lines.push(line.trimEnd());

  if (maxLines && lines.length > maxLines) {
    const clipped = lines.slice(0, maxLines);
    let last = clipped[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    clipped[maxLines - 1] = `${last}…`;
    return clipped;
  }
  return lines;
}

interface StyledSeg {
  text: string;
  font: string;
  color: string;
}

function measureRichLines(
  ctx: CanvasRenderingContext2D,
  segs: StyledSeg[],
  maxWidth: number,
  maxLines: number
): StyledSeg[][] {
  // Flatten into atomic tokens preserving style
  const atoms: StyledSeg[] = [];
  for (const seg of segs) {
    for (const tok of tokenize(seg.text)) {
      atoms.push({ text: tok, font: seg.font, color: seg.color });
    }
  }

  const lines: StyledSeg[][] = [];
  let cur: StyledSeg[] = [];
  let curW = 0;

  for (const atom of atoms) {
    if (cur.length === 0 && atom.text === ' ') continue;
    ctx.font = atom.font;
    const w = ctx.measureText(atom.text).width;
    if (curW + w <= maxWidth || cur.length === 0) {
      cur.push(atom);
      curW += w;
    } else if (NO_LINE_START.has(atom.text)) {
      cur.push(atom);
      curW += w;
    } else {
      lines.push(cur);
      if (lines.length >= maxLines) {
        // Append ellipsis to last line
        const lastLine = lines[lines.length - 1];
        const ref = lastLine[lastLine.length - 1] || atom;
        if (lastLine.length > 1) lastLine.pop();
        lastLine.push({ text: '…', font: ref.font, color: ref.color });
        return lines;
      }
      cur = atom.text === ' ' ? [] : [atom];
      curW = atom.text === ' ' ? 0 : w;
    }
  }
  if (cur.length > 0 && lines.length < maxLines) {
    lines.push(cur);
  }
  return lines;
}

function drawRichLines(
  ctx: CanvasRenderingContext2D,
  lines: StyledSeg[][],
  x: number,
  startY: number,
  lineHeight: number
): number {
  let y = startY;
  for (const line of lines) {
    let cx = x;
    for (const atom of line) {
      ctx.font = atom.font;
      ctx.fillStyle = atom.color;
      ctx.fillText(atom.text, cx, y);
      cx += ctx.measureText(atom.text).width;
    }
    y += lineHeight;
  }
  return y;
}

/* ------------------------------------------------------------------ Main Swiss Poster Renderer */

/**
 * Renders the locked Pure-White Swiss Cold-Gothic 3:4 poster onto a Canvas.
 * Logical grid: 540 x 720, scaled cleanly to canvas.width x canvas.height (2160 x 2880 @4x).
 */
export function renderSwissPoster(canvas: HTMLCanvasElement, draft: PosterDraft): void {
  const LOGICAL_W = 540;
  const LOGICAL_H = 720;
  const SCALE = 4; // 2160 x 2880 ultra-crisp PNG

  if (canvas.width !== LOGICAL_W * SCALE) canvas.width = LOGICAL_W * SCALE;
  if (canvas.height !== LOGICAL_H * SCALE) canvas.height = LOGICAL_H * SCALE;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'top';

  const pal = PALETTES[draft.accent] || PALETTES['swiss-red'];
  const isAiry = draft.density === 'airy';
  const maxPts = isAiry ? 2 : 3;
  const proPts = draft.proPoints.slice(0, maxPts);
  const conPts = draft.conPoints.slice(0, maxPts);
  const conPct = 100 - draft.proPct;

  const padX = 34;
  const contentW = LOGICAL_W - padX * 2; // 472

  // Pure White Swiss Canvas
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

  let y = 28;

  /* 1. SUBDUED HEADER (Only quiet brand left + issue/date right) */
  ctx.font = `500 10.5px ${FONT_SANS}`;
  ctx.fillStyle = '#A1A1AA';
  ctx.textAlign = 'left';
  ctx.fillText(draft.brand || '科技漫游Gavin.MindIO', padX, y);

  ctx.font = `400 10.5px ${FONT_MONO}`;
  ctx.fillStyle = '#A1A1AA';
  ctx.textAlign = 'right';
  ctx.fillText(`${draft.issueNo} · ${draft.day}`, LOGICAL_W - padX, y);
  ctx.textAlign = 'left';

  y += 22;
  ctx.fillStyle = '#E4E4E7';
  ctx.fillRect(padX, y, contentW, 1);
  y += 17;

  /* 2. TOPIC BADGE + AUTHOR + CONTROVERSY STATS */
  ctx.font = `600 11px ${FONT_SANS}`;
  const topicText = draft.topic || '今日热议';
  const topicW = ctx.measureText(topicText).width + 14;
  const topicH = 20;

  ctx.strokeStyle = '#18181B';
  ctx.lineWidth = 1;
  ctx.strokeRect(padX + 0.5, y + 0.5, topicW, topicH);
  ctx.fillStyle = '#18181B';
  ctx.fillText(topicText, padX + 7, y + 4.5);

  if (draft.authorHandle) {
    ctx.font = `400 11px ${FONT_MONO}`;
    ctx.fillStyle = '#71717A';
    ctx.fillText(draft.authorHandle, padX + topicW + 10, y + 4.5);
  }

  // Right stats: 回复 xxx | 争议指数 xx
  ctx.textAlign = 'right';
  const scoreStr = `争议指数 ${draft.score}`;
  ctx.font = `600 11px ${FONT_MONO}`;
  const scoreW = ctx.measureText(scoreStr).width;
  ctx.fillStyle = pal.scoreColor;
  ctx.fillText(scoreStr, LOGICAL_W - padX, y + 4.5);

  ctx.font = `400 11px ${FONT_MONO}`;
  ctx.fillStyle = '#D4D4D8';
  ctx.fillText('|', LOGICAL_W - padX - scoreW - 8, y + 4.5);

  ctx.fillStyle = '#71717A';
  ctx.fillText(`回复 ${draft.replies}`, LOGICAL_W - padX - scoreW - 18, y + 4.5);
  ctx.textAlign = 'left';

  y += topicH + (isAiry ? 16 : 14);

  /* 3. HERO CLAIM (Bold Cold Gothic) */
  const claimSize = isAiry ? 24 : 22.5;
  const claimLH = Math.round(claimSize * 1.32);
  ctx.font = `800 ${claimSize}px ${FONT_SANS}`;
  ctx.fillStyle = '#09090B';
  const claimLines = wrapText(ctx, draft.claim, contentW, 3);
  for (const line of claimLines) {
    ctx.fillText(line, padX, y);
    y += claimLH;
  }

  y += isAiry ? 8 : 6;

  /* 4. FULL EXPOSITION */
  const expSize = isAiry ? 12.5 : 12;
  const expLH = isAiry ? 20.5 : 19.5;
  ctx.font = `400 ${expSize}px ${FONT_SANS}`;
  ctx.fillStyle = '#3F3F46';
  const expLines = wrapText(ctx, draft.explanation, contentW, isAiry ? 4 : 4);
  for (const line of expLines) {
    ctx.fillText(line, padX, y);
    y += expLH;
  }

  y += isAiry ? 18 : 14;

  /* 5. CRUX & STANCE METER (Architectural Rule Band) */
  ctx.fillStyle = '#18181B';
  ctx.fillRect(padX, y, contentW, 1.5);
  y += isAiry ? 14 : 11;

  ctx.font = `700 10px ${FONT_SANS}`;
  ctx.fillStyle = '#71717A';
  ctx.fillText('争议焦点', padX, y + 2.5);

  const cruxOffsetX = padX + 52;
  ctx.font = `700 13px ${FONT_SANS}`;
  ctx.fillStyle = '#09090B';
  const cruxLines = wrapText(ctx, draft.crux, contentW - 52, 2);
  let cruxY = y;
  for (const line of cruxLines) {
    ctx.fillText(line, cruxOffsetX, cruxY);
    cruxY += 18.5;
  }

  y = cruxY + 8;

  // Razor-thin 4px stance bar
  const barGap = 2;
  const barProRatio = Math.max(0.04, Math.min(0.96, draft.proPct / 100));
  const proBarW = Math.round((contentW - barGap) * barProRatio);
  const conBarW = contentW - barGap - proBarW;

  ctx.fillStyle = pal.barPro;
  ctx.fillRect(padX, y, proBarW, 4);
  ctx.fillStyle = pal.barCon;
  ctx.fillRect(padX + proBarW + barGap, y, conBarW, 4);

  y += 10;

  // Only 正方 X% and 反方 Y%
  ctx.font = `600 10.5px ${FONT_MONO}`;
  ctx.fillStyle = pal.proColor;
  ctx.textAlign = 'left';
  ctx.fillText(`正方 ${draft.proPct}%`, padX, y);

  ctx.fillStyle = pal.conColor;
  ctx.textAlign = 'right';
  ctx.fillText(`反方 ${conPct}%`, LOGICAL_W - padX, y);
  ctx.textAlign = 'left';

  y += 20;
  ctx.fillStyle = '#E4E4E7';
  ctx.fillRect(padX, y, contentW, 1);

  /* 6. PRO & CON ARGUMENTS (Vertically balanced in remaining space with clean bottom whitespace) */
  const bottomMargin = 34;
  const availH = LOGICAL_H - bottomMargin - y;

  const ptFontSize = isAiry ? 12.5 : 11.5;
  const ptLH = isAiry ? 19.5 : 18;
  const ptGap = isAiry ? 9 : 6.5;
  const ptTextMaxW = contentW - 14 - 22; // left border pad + number col

  const boldFont = `700 ${ptFontSize}px ${FONT_SANS}`;
  const regFont = `400 ${ptFontSize}px ${FONT_SANS}`;

  function layoutBlock(points: PosterPoint[]) {
    const items = points.map((pt, idx) => {
      const segs: StyledSeg[] = pt.k
        ? [
            { text: pt.k, font: boldFont, color: '#09090B' },
            { text: ' — ', font: regFont, color: '#D4D4D8' },
            { text: pt.t, font: regFont, color: '#27272A' },
          ]
        : [{ text: pt.t, font: regFont, color: '#27272A' }];
      const lines = measureRichLines(ctx!, segs, ptTextMaxW, isAiry ? 3 : 2);
      return { num: `0${idx + 1}`, lines, h: lines.length * ptLH };
    });
    const headerH = isAiry ? 26 : 23;
    const bodyH = items.reduce((acc, it) => acc + it.h, 0) + Math.max(0, items.length - 1) * ptGap;
    return { items, totalH: headerH + bodyH, headerH };
  }

  const proLayout = layoutBlock(proPts);
  const conLayout = layoutBlock(conPts);
  const midGap = isAiry ? 28 : 22;
  const combinedH = proLayout.totalH + midGap + conLayout.totalH;

  // Center vertically within remaining area, slightly biased upward for classic Swiss bottom breathing room
  const topOffset = Math.max(14, Math.floor((availH - combinedH) * 0.44));
  let blockY = y + topOffset;

  function drawCampBlock(
    label: string,
    accentColor: string,
    labelBg: string,
    labelText: string,
    layout: ReturnType<typeof layoutBlock>,
    startY: number
  ): number {
    // 2.5px vertical accent rule
    ctx!.fillStyle = accentColor;
    ctx!.fillRect(padX, startY, 2.5, layout.totalH);

    const innerX = padX + 14;
    // Tag badge
    ctx!.font = `700 10px ${FONT_SANS}`;
    const tagW = ctx!.measureText(label).width + 12;
    ctx!.fillStyle = labelBg;
    ctx!.fillRect(innerX, startY, tagW, 17);
    ctx!.fillStyle = labelText;
    ctx!.fillText(label, innerX + 6, startY + 3.5);

    let cy = startY + layout.headerH;
    for (const item of layout.items) {
      ctx!.font = `400 10px ${FONT_MONO}`;
      ctx!.fillStyle = '#A1A1AA';
      ctx!.fillText(item.num, innerX, cy + 2);

      drawRichLines(ctx!, item.lines, innerX + 22, cy, ptLH);
      cy += item.h + ptGap;
    }
    return startY + layout.totalH;
  }

  const afterProY = drawCampBlock('正方', pal.proColor, pal.proLabelBg, pal.proLabelText, proLayout, blockY);

  // Hairline between Pro and Con
  ctx.fillStyle = '#F4F4F5';
  ctx.fillRect(padX, afterProY + Math.floor(midGap / 2), contentW, 1);

  drawCampBlock('反方', pal.conColor, pal.conLabelBg, pal.conLabelText, conLayout, afterProY + midGap);

  ctx.restore();
}
