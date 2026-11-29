---
name: opinion-front
description: 锋面 · 每日观点（Opinion Front）工作流：调阅每日 X 争议观点日报、一键同步 gavinmind.com/front/、本地抓取与 Antigravity 原生 AI 观点筛选/争议焦点深读、管理关注名单，以及将高争议观点转为选题、闪念、语录卡与文章大纲。当用户提到「今日锋面」「锋面」「X 争议观点」「大佬吵什么」「观点选题」或「关注名单」时激活。
---

# 锋面 · 每日观点（Opinion Front）

「锋面」源自 `https://gavinmind.com/front/`，核心理念：**只要观点，不要新闻；按争议度排序**（`0.45×回复比 + 0.30×引用比 + 0.25×爆发倍数`，叠加回复规模权重），服务于观点型创作者的每日选题与深度拆解。

## 常见场景与标准流程

### 1. 「今日锋面」/ 梳理今天最值得写的观点
1. 调用 `open_opinion_front`（同时把交互面板展开给用户）或 `get_daily_front` 读取最新一期日报。
2. 若本地还没有今天（或最近一期）的日报，或用户希望补充 X 以外的全网热点：
   - 优先调用 `sync_from_live_site`（秒级同步 `gavinmind.com/front/` 现成日报，不额外消耗 `twitterapi.io` 额度）。
   - 调用 `fetch_multi_source_candidates` 可在 X 之外免费补充采集知乎热榜、微博热搜、B站热门、虎扑/豆瓣、Hacker News、Reddit 与主流新闻/自定义 RSS 的高热候选，直接进入同一套争议度筛选、深读与瑞士风海报模板。
   - 如果用户明确要求“本地从 X 重新抓一轮”，再调用 `fetch_x_candidates`。
3. 结合争议度、立场分裂度（越接近 50/50 或「被反驳」越有讨论张力）和中文语境本土化潜力，向用户提炼 **3–5 条最值得写的观点**：
   - 每条给出一句话论点、争议度与立场比例、核心冲突，以及 **2 个可直接落笔的切入角度**（如反着写、中国本土化映射、结合个人实践经历）。
   - 询问是否直接存入本地「选题池 / 闪念库」（`save_creator_note`）或起文章/短视频大纲。

### 2. Antigravity 原生 AI 筛选与深读（零额外 LLM Key 模式）
当本地用 `fetch_x_candidates` 或 `fetch_multi_source_candidates` 抓取了新候选且未配置外部 DeepSeek Key 时，直接由当前对话模型完成两阶段分析：

1. **阶段一：观点筛选（`stage=0` → `classify`）**
   - 调用 `get_pending_for_ai(day, stage=0, limit=12)` 获取待筛选原帖。
   - 按严格标准逐条判断：
     - **保留（`op: true`）**：对科技与 AI、商业与创业、职业与财富、教育、婚恋与两性、社会与文化、公共政策、人生哲学表达了可争论立场、判断或价值观的帖子。
     - **丢弃（`op: false`）**：纯新闻/事实播报、产品发布/广告、活动通知、日常寒暄/玩梗、只有链接、纯提问。
   - 保留的条目产出：`claim`（≤40 字犀利中文论点，不加引号）、`zh`（忠实中文翻译）、`topic`（2–6 字话题名）、`grp`（`tech` / `invest` / `biz` / `culture` / `zh`）。
   - 调用 `submit_ai_analysis(day, kind="classify", items=[...])` 写回。

2. **阶段二：争议焦点深读（`stage=2` → `deep`）**
   - 调用 `get_pending_for_ai(day, stage=2, limit=6)` 获取观点 + 从 `twitterapi.io` 抓回并缓存的真实前 30 条高赞回复（带 `#n` 编号和点赞数 `l`）。
   - 逐条提炼：
     - `crux`：一句 ≤30 字中文问句，直击双方真正在争什么（不要复述原帖）。
     - `pro_pct`：支持原帖回复的大致百分比（整数 0–100）。
     - `pro_points` / `con_points`：各 2–3 条 `{"k":"2-6字关键词","t":"35字内解释"}`，互不重复。
     - `pro_voice` / `con_voice`：`{"n": 真实回复编号, "zh": "40字内中文翻译"}` 或 `null`（**必须严格对应返回的真实 `#n` 编号，绝不编造点赞数**）。
     - `pro` / `con`：各一句 ≤50 字总括。
     - `angles`：2–3 个适合中文观点型博主的切入角度（反着写、本土化、行业经验切入）。
     - `quote`：一句 ≤20 字适合做语录卡的短句。
   - 调用 `submit_ai_analysis(day, kind="deep", items=[...])` 写回。

3. **阶段三：生成今日要点（`digest`）**
   - 综合当天 Top 争议观点，写 3 句 ≤45 字的中文「今日要点」，调用 `submit_ai_analysis(day, kind="digest", points=[...])`。
   - 最后调用 `open_opinion_front(day)` 刷新交互面板展示成品。

### 3. 选题池、闪念库、观点海报与关注名单
- **一键生成瑞士风观点海报**：在交互面板选中任意一条观点，点击卡片上的「生成海报」，即可实时预览 3:4 纯白瑞士冷峻黑体海报（固定署名 `科技漫游Gavin.MindIO`），支持原地微调文案、切换标准/留白版式与瑞士红黑/冷蓝砖红配色，勾选「自动存 iCloud」一键导出 `2160×2880` 高清 PNG 至本地归档并同步到 iCloud Drive（`科技漫游-每日观点海报`），手机端直接下载发布。
- 收藏观点：调用 `save_creator_note(item_id, kind="topic" | "memo")`，自动写入 SQLite 并导出 Markdown。
- 查看归档：调用 `list_creator_notes` 读取选题池与闪念，辅助用户起大纲、写金句或做语录卡。
- 名单管理：调用 `manage_watchlist` 查看 72+ 关注账号、批量粘贴新增、换组或查看近 7 天上榜 ≥3 次的名单外建议加入作者。
