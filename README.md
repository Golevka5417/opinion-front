# 锋面 · 每日观点（Opinion Front）Antigravity 插件

将 `https://gavinmind.com/front/` 的全部核心能力迁移至 Antigravity 的原生插件：

- **交互式 MCP App**：还原方块风双屏设计（**每日观点** + **关注名单** + **选题/闪念库** + **引擎设置**），支持从左侧边栏全屏打开、右侧辅助面板打开，以及对话内唤起。
- **双模式数据引擎**：
  - **一键同步现网日报**：直接拉取 `gavinmind.com/front/` 最近几天日报与关注名单到本地 SQLite，打开即用且避免重复消耗 API 额度。
  - **本地独立引擎**：支持配置 `twitterapi.io` Key 本地按双线规则抓 X 并用原版公式计算争议度；AI 筛选与争议焦点深读优先由 Antigravity 当前对话模型直接完成（零额外 LLM 费用），也可选填 DeepSeek/OpenAI 兼容 Key 跑全自动流程。
- **本地主权归档**：点击「存为选题」「存闪念」同时存入本地 SQLite 并导出为标准 Markdown 文件（默认 `${PLUGIN_DATA}/archive/topics|memos/`，可在设置中改为你的 Obsidian 目录）。
- **原生对话联动**：卡片内一键「问 AI 拆解」「附加到对话」「做语录卡」「用 AI 起大纲」。
