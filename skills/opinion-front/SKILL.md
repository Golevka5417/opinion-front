---
name: opinion-front
description: 锋面 2.0（Opinion Front）全网争议监测与辩论深读工作流：每日采集全网中英文最高热度事件、新闻与观点（知乎/微博/B站/虎扑/豆瓣 + Hacker News/Reddit + Google News/主流媒体 RSS + X），严格以争议程度为收录标准，跨平台聚合成完整、犀利、极具戏剧张力的「辩论交锋卷宗」，并支持 X 观点流、关注名单、瑞士风海报与本地选题/闪念库。当用户提到「今日锋面」「锋面」「全网争议」「今天大家在吵什么」「热点辩论」「X 争议观点」「观点选题」或「关注名单」时激活。
---

# 锋面 2.0 · 全网争议雷达 × 辩论交锋卷宗

「锋面 2.0」从单一 X 平台升级为**全网多源争议监测引擎**：每天监测中英文全网最高热度的**事件、新闻与观点**，严格以**争议程度 × 热度 × 立场撕裂度**为收录标准，把同一事件跨平台的报道与交锋聚合成**深度议题卡**，并用**完整、有逻辑对抗感与阅读吸引力的「辩论交锋风」**呈现。

---

## 核心场景与标准工作流

### 1. 「今日锋面」/ 梳理今天全网最有争议的热点与观点（默认主流程）
1. 调用 `open_opinion_front(view="issues")`（展开交互面板）或 `get_daily_issues` 检查今日全网争议榜。
2. 若本地今天尚无全网争议卷宗：
   - 调用 `fetch_multi_source()` 一键并发抓取免费公开信源（知乎热榜、微博热搜、B站热门、虎扑/豆瓣、Hacker News、Reddit、Google News/主流媒体 RSS）并融合本地今日 X 数据（若用户希望同时拉最新 X 数据，可先 `sync_from_live_site` 或 `fetch_x_candidates`）。
   - 若用户未配置外部 LLM Key（或未开启 `run_llm`），直接由当前 Antigravity 模型零成本完成「**聚类筛选 → 辩论交锋风深读**」：
     1. 调用 `get_pending_signals(day, limit=75)` 读取多源原始信号与真实评论样本。
     2. **严格以争议程度筛选**：剔除高热但一边倒无争议的纯灾害、官宣、促销、娱乐八卦；把指向同一事件的跨平台信号聚合成 **Top 6–8 个最具争议的焦点议题**。
     3. **按「辩论交锋风」撰写完整卷宗**（绝不用干瘪的 20–35 字短句敷衍！）：
        - `title`：精准有力的议题标题（15–28 字）
        - `hook`：**吸睛开场钩子**（40–80 字，一句话点爆冲突感或反常识张力）
        - `background`：**完整事件脉络**（160–260 字，交代导火索、关键事实与各方动作，读完无需再去搜新闻）
        - `debate_motion`：**正式核心辩题**（辩论赛风格，20–45 字，直击本质分歧）
        - `pro_case` & `con_case`：**正反完整立论**——包含鲜明立场宣言 `stance`、2–3 条完整论证链 `arguments`（每条必须写透 `point` 论点 + 90–150 字完整 `reasoning` 逻辑推演与论据 + `premise` 隐含价值前提），以及来自素材的真实代表原声 `voices`（保留真实平台与 `url`，绝不编造链接）
        - `cross_exam`：**回合式互相质询**（2–3 轮，`round_title` + 70–120 字直击对方死穴的犀利 `challenge` + 70–120 字正面拆招 `rebuttal`）
        - `third_view`：**第三视角 / 破局洞察**（150–240 字，跳出非黑即白，揭示深层结构性矛盾、利益博弈或长期周期变量）
        - `creator_kit`：可直接用于文章/视频的 80–120 字强钩子 `opening_script`、3 个高张力切入角度 `angles`、一句传播金句 `quote`
        - `signal_ids`：关联的原始信号 ID 数组（系统会自动回填可点击的多源原链与覆盖平台）
     4. 调用 `submit_issue_dossiers(day, issues=[...], issue_points=[3句今日全网锋面速览], signal_ids_processed=[...])` 写回本地 SQLite。
     5. 最后调用 `open_opinion_front(day, view="issues")` 刷新面板，并在对话中用同样**完整、有戏剧张力的辩论交锋风**为用户重点推荐今日最值得读/写的 2–3 场焦点交锋。

### 2. X 观点流（保留原 1.0 双线能力）
- 当用户明确只看 X 平台观点时，可调用 `open_opinion_front(view="home")` 或 `get_daily_front`。
- 无本地 X 数据时优先 `sync_from_live_site`（秒级同步 `gavinmind.com/front/`）；用户明确要求本地重抓时调用 `fetch_x_candidates`，并沿用 `get_pending_for_ai` → `submit_ai_analysis`（`classify` / `deep` / `digest`）流程。

### 3. 选题池、闪念库、瑞士风海报与关注名单
- **收藏全网辩论卷宗或 X 观点**：调用 `save_creator_note(issue_id=..., kind="topic" | "memo")` 或 `save_creator_note(item_id=..., kind="topic" | "memo")`，自动写入 SQLite 并导出完整结构化 Markdown（支持指向 Obsidian 仓库）。
- **一键生成瑞士风 3:4 观点/辩论海报**：在「全网争议榜」或「X 观点流」点击任意卡片的「生成海报」，实时预览与微调文案，一键导出 `2160×2880` 高清 PNG 并可选同步 iCloud Drive。
- **跨期检索与名单管理**：`search_opinions` 同时检索历史全网争议议题与 X 观点；`manage_watchlist` 管理 X 关注名单。
