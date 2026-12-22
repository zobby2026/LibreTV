# 片源元数据、多阶段搜索、打分匹配与播放容错架构规范

本文档完整打包自 `YingxiaHarmony`（v1.0.4）与 `yingxia-tmdb-worker` 的线上方案，涵盖 **云端别名自动补全 → CMS 并发搜索与健康度调度 → 0~100 分片源打分引擎 → 实时 M3U8 探活与分档优选 → 剧集/综艺选集对齐 → 播放期自动切源容错** 全链路，可直接作为 Next.js / Web 影视项目（如 LibreTV）的重构与移植规范。

---

## 1. 全链路数据流总览

```
TMDB / 发现页点击影片
  │
  ├─► [1] 云端元数据详情 (/v1/details)
  │       ├─ TMDB 详情 + 演职员 + 分季 + 集数 + 时长 + otherNames
  │       └─ 并行触发豆瓣别名自动补全 (D1 缓存 7 天 / 超时 1.5s 不阻塞) → 合并置顶至 otherNames
  │
  ├─► [2] 多阶段流式搜索 (DetailPage + CmsClient)
  │       ├─ P0: 命中 10 分钟关键词缓存且 Top1 >= 50 分 → 0ms 秒开
  │       ├─ P1: 主标题并发搜全部启用 CMS 源（按健康度/EMA延迟排序，跳过冷却源）
  │       │      └─ 900ms 内未拿到 >=70 分直链 → 并行补搜 originalName + 最多3个中文别名 + 1个英文别名
  │       └─ P2: 若前两轮最高分 < 50 且主标题为 >=4 字纯中文 → 2字前缀兜底补搜（解决译名差1字）
  │
  ├─► [3] 0~100 分片源打分引擎 (SourceMatcher)
  │       └─ 标题/别名/单字插入容错 + 季号严格对齐 + 类型/综艺保护 + 集数 + 年份 + 演职员 + 时长 - 非正片惩罚
  │          ├─ >= 70: 高匹配（流式阶段首个直链即解锁首播）
  │          ├─ 50~69: 匹配（允许自动绑定）
  │          ├─ 30~49: 待核对（不自动播放，保留在切换源列表供手动核对）
  │          └─ < 30: 不匹配（直接过滤）
  │
  ├─► [4] 实时流探活 & 分档择优 (Top 6 并行)
  │       ├─ 校验 HTTP 2xx/3xx + 非 HTML + 合法 #EXTM3U
  │       ├─ 解析 Master Playlist 最高分辨率 + 子 m3u8
  │       ├─ 探测首个媒体分片 (Range: bytes=0-1)，拦截索引 200 但分片 403/404
  │       ├─ 长视频/电影校验 #EXTINF 总时长，剔除预告片/残片假源
  │       └─ 分档优选：先锁定最高匹配档（>=50 且距最高分 <=10），再在同档内按「画质 + 延迟」择优
  │
  ├─► [5] 剧集/综艺选集对齐
  │       └─ 以 TMDB 分季元数据为主轴 → 精确集/期号 → 综艺 ±4 天播出日期对齐 → 过滤特辑顺序兜底
  │
  └─► [6] 播放启动与容错回退
          ├─ 详情页选集：当前线路 → 当前源其他线路 → 其他 >=50 分未失效源自动切换
          └─ 播放期容错：网页播放页直链嗅探 → 加载超时/报错重试 → 自动切换下一可用直链线路/片源
```

---

## 2. 云端元数据与豆瓣别名自动补全（`yingxia-tmdb-worker`）

解决核心痛点：新上线的外语片/剧集在 TMDB 上常使用港台译名或直译（例如 `以他之名`），而国内 CMS 采集站与豆瓣普遍使用另一译名（例如 `以他人之名`）。在自建元数据 Worker 侧自动合并豆瓣别名后，全端零发版即可生效。

### 2.1 豆瓣别名三级抓取策略（`src/douban.ts`）

导出函数 `doubanAliases(fetcher, { type, id, names, year })`：

1. **快速搜索**：依次用 `names`（主中文名、原名、首个英文别名）请求 `https://www.douban.com/j/search_suggest?q=<name>`，过滤 `type === 'movie' | 'tv'` 的卡片，通过 `pick(cards, title)` 匹配同名（忽略季后缀与标点）且年份差 `<= 1` 的条目。
2. **主体详情核验**：
   - 命中卡片后请求 `https://m.douban.com/rexxar/api/v2/{movie|tv}/{id}`（404 时互换 `movie`/`tv` 重试），提取 `title`、`original_title` 和 `aka[]`。
   - 若 `pick` 未直接命中，取前 2 个年份兼容的候选卡片拉取详情，验证 `title / original_title / aka` 是否与 `names` 存在交集（解决陆/港/台译名差异）。
3. **Wikidata 兜底**：若豆瓣搜索仍未命中，通过 SPARQL 查询 Wikidata：
   - 电影用 `P4947`（TMDB movie ID），剧集用 `P4983`（TMDB TV ID），关联提取 `P4529`（豆瓣 ID），再拉取豆瓣详情。
4. **排序与截断**：`collectSubjectAliases()` 去重（NFKC 小写去标点），**中文别名排在前面**，其余语言排在后面，最多返回 12 条。

### 2.2 零延迟回归缓存架构（`src/index.ts`）

仅在 `/v1/details` 触发（`/v1/catalog` 列表页不触发，避免拖慢发现页）：

- **三级缓存**：
  1. Worker Isolate 内存 LRU（`aliasMemory`，容量上限 5000 条，读出后缓存 1 小时）。
  2. Cloudflare D1（复用已有 `trakt_ratings` 表，键名 `douban_alias:<type>:<id>`）：
     - 有别名命中：`DOUBAN_ALIAS_KEEP = 7 天`
     - 无结果空缓存：`DOUBAN_ALIAS_MISS_KEEP = 12 小时`
  3. 实时抓取：`fetchDoubanAliasesCached()` 与 `rated()` 通过 `Promise.all` 并行执行。
- **超时熔断与异步落库**：
  - 使用 `Promise.race([job, timeout(1500ms)])`，豆瓣慢或限流时最多等 1500ms 即返回空数组不阻塞详情页。
  - 同时通过 `ctx.waitUntil(job)` 保证后台抓取完成后写入 D1，下次请求即刻 0ms 命中。
- **合并规则（`mergeOtherNames`）**：将豆瓣别名排在 TMDB `otherNames` 之前，去除与主标题相同的项，去重后最多保留 30 条。

### 2.3 客户端元数据字段契约

前端/Web 端在解析详情接口时需保留以下字段供搜索与打分使用：

| 字段 | 类型 | 用途 |
| :--- | :--- | :--- |
| `title` | `string` | 主显示标题 |
| `originalName` | `string?` | 原语种标题（P1 补搜 + 标题打分） |
| `otherNames` | `string[]?` | 豆瓣 + TMDB 合并别名（P1 补搜 + 标题打分） |
| `tmdbType` | `'movie' \| 'tv'` | 区分电影与剧集打分模型 |
| `isVariety` | `boolean?` | TMDB `genreIDs` 含 `10764`(真人秀) 或 `10767`(脱口秀)，或类型含综艺/真人秀/脱口秀 |
| `year` / `releaseDate` | `string` | 首播/上映年份 |
| `runtimeMinutes` | `number?` | 单集/电影标准时长（分钟），用于 M3U8 假源时长反作弊 |
| `seasons` | `number[]?` | 有效季号列表（过滤 `seasonNumber <= 0` 或 `episodeCount <= 0`） |
| `episodeCount` / `totalEpisodeCount` | `number?` | 当前季集数与全剧总集数 |
| `cast` / `crew` | `{ name: string }[]?` | 演职员列表，用于与 CMS `vod_actor` / `vod_director` 交叉验证 |
| `seasonMetaMap` | `Map<number, EpisodeMeta>` | 当前季每集的 `number`、`name`、`airDate`、`runtime`、`still`、`overview` |

---

## 3. 苹果 CMS 采集源搜索、健康度与线路清洗（`CmsClient`）

### 3.1 源站健康度与自适应排序

维护每个 `sourceId` 的运行期健康画像 `SourceHealth`：

- **EMA 延迟**：成功时更新 `emaLatencyMs = Math.round(old * 0.6 + latencyMs * 0.4)`，重置 `failCount = 0` 与 `cooldownUntil = 0`。
- **失败冷却**：连续失败次数达到 `SOURCE_COOLDOWN_FAIL_THRESHOLD = 5` 时进入 `SOURCE_COOLDOWN_MS = 2 分钟` 冷却期。
- **慢节点豁免**：流式搜索时，仅对明确 HTTP 错误或解析异常计入失败；请求超时（`elapsed >= timeoutMs - 300`）不计入冷却，避免网络波动误杀优质慢源。
- **排序规则（`orderSourcesByHealth`）**：非冷却源优先于冷却源，同组内按 `emaLatencyMs` 升序排列。若全部源都在冷却中则自动降级为全量重试。

### 3.2 流式并发搜索与缓存

- **接口格式**：`{api}?ac=videolist&wd={encodeURIComponent(keyword)}`（已含 `?` 则用 `&` 拼接）。
- **流式回调（`searchSourcesStreaming`）**：
  - 单源超时默认 `5500ms`，全量启用源并发发出，哪个源先返回就立即调用 `onBatch(items, source, latencyMs)` 增量打分与解锁首播。
  - 支持 `shouldCancel()` 取消令牌，切换影片或切换季时立即丢弃过期回调。
- **关键词缓存（`matchCache`）**：TTL `10 分钟`（`MATCH_CACHE_TTL_MS = 600000`），键为 `keyword.trim().toLowerCase()`。支持详情页跳转前调用 `prefetchDetailSources(title)` 后台预热。

### 3.3 播放线路解析与直链净化（`parsePlayRoutes`）

解析 `vod_play_from`（`$$$` 分隔）与 `vod_play_url`（线路间 `$$$` 分隔，集间 `#` 分隔，集名与地址 `$` 分隔）：

1. **链接合法性**：剥离 `|` 后的自定义请求头（如 `url|Referer=...`），仅保留 `http://` 或 `https://`，并按广告屏蔽规则过滤。
2. **直链与网页线路识别**：
   - `isDirectMediaUrl`：匹配 `/\.(m3u8|mp4|flv|mpd|mov|ts)(\?|#|$)/i`。
   - `isSuspectedWebUrl`：非直链且匹配 `/\.(html|htm)(\?|#|$)/i`，或包含 `/share/`、`/jiexi`、`jx=`、`parse?url=`、`player/?url=`。
3. **线路打分排序（`scorePlayRoute`）**：
   - 疑似网页线路：`-100`
   - `.m3u8` 直链：`+100`；`.mp4` 直链：`+90`；其他直链媒体：`+60`；URL 含 `m3u8`：`+50`
   - 线路名含 `m3u8`：`+20`；含 `mp4` 或 `直连`：`+15`
4. **网页线路自动剔除**：若同一片源内已存在至少一条非网页直链线路，直接丢弃同源附带的网页播放页线路，避免播放器误选。
5. **短剧过滤**：开启屏蔽短剧时，过滤 `type_name` 或 `vod_name` 含 `短剧|微短剧|竖屏短剧|爽剧|爽文|反转爽|女频|男频|恋爱短剧|都市短剧|古装短剧|脑洞短剧|有声动漫` 的条目。

---

## 4. 片源匹配打分模型（0~100 分，`SourceMatcher`）

核心入口：
```ts
assessSourceMatch(
  target,            // TMDB 目标影片
  candidate,         // CMS 候选条目
  preferredSeason,   // 当前选中的季号 (1, 2, ...)
  seasonEpisodeCount,// 本季预期集数
  seasonAvgRuntime,  // 本季平均单集时长（分钟）
  seasonAirYear,     // 本季首播年份（优先取本季分集最早 airDate 年份）
  seasonName,        // 独立季名（排除通用「第N季」「Season N」）
  airedEpisodeCount  // 本季截至目前已播集数
): { score: number; tier: 'high' | 'medium' | 'weak' | 'reject'; label: string }
```

### 4.1 标题标准化与季/年提取

- **`extractTitleYear(title)`**：提取末尾 4 位年份 `/(?:^|[^0-9])(19\d{2}|20\d{2})(?:年|季)?\s*[)）\]】]?$/`。
- **`extractSeasonNumber(title)`**：
  1. `第\s*([0-9]+|[一二两三四五六七八九十]+)\s*[季部]`（支持中文 1~29，含 `二十`~`二十九`）
  2. `(?:season|s)\s*0*(\d{1,2})\b`（忽略大小写）
  3. 先剔除末尾 4 位年份，再匹配空格+数字 `\s([12]\d|[2-9])$` 或汉字紧跟数字 `[\u4e00-\u9fa5]([12]\d|[2-9])$`（支持 `奔跑吧12`、`极限挑战10`、`种地吧3`）。
- **`normalizeTitleForMatch(raw)`**：
  1. 转小写
  2. 移除 `第N季/部`、`Season N / S0N`
  3. 移除末尾 4 位年份 `[（(\[]?\s*(?:19\d{2}|20\d{2})年?\s*[）)\]]?\s*$`
  4. 移除汉字末尾 2~29 季号 `([\u4e00-\u9fa5])(?:[12]\d|[2-9])$` → `$1`
  5. 移除版本/画质/配音/综艺后缀：`中文版|国语版|粤语版|英文版|英语版|日语版|韩语版|原声版|普通话版|普通话|国语|粤语|中配|全集|完整版|未删减版|无删减|高清版|蓝光版|修复版|纯享版|加更版|会员版|尊享版`
  6. 移除所有标点与空白。

### 4.2 各维度分值明细（基础分 `base = 18`）

#### (1) 标题相似度（`baseTitleScore`，初始 `-40`，取所有目标标题 × 候选主副标题最大值）

目标标题集合：`[target.title, target.originalName, ...target.otherNames, seasonName]`；候选标题集合：`[candidate.title, ...candidate.subTitle.split(/[,，/、;|]+/)]`。

| 匹配情形 | 得分 | 说明 |
| :--- | :---: | :--- |
| 原文小写完全一致 | `+46`（主标题对主标题）/ `+44`（别名） | 最高置信度 |
| 标准化后完全一致 | `+44`（主标题对主标题）/ `+42`（别名） | 忽略标点/季号/年份/清晰度后缀 |
| 4 字及以上纯中文单字插入/省略有序子序列 | `+36` | 如 `以他之名` ↔ `以他人之名`（长度差 1，均 `>=4` 字纯中文） |
| 包含关系且 `tNorm.length > 3`、`minLen >= 2`、`ratio >= 0.55` | `+30` | 常规副标题/前后缀差异 |
| 短剧名（`tNorm.length <= 3`，如 `信号`）前缀包含且 `minLen >= 2`、`ratio >= 0.65` | `+24` | 严禁任意子串，防止 `心动的信号` 混入 `信号` |
| 其他包含关系且 `tNorm.length > 3`、`minLen >= 3` | `+14` | 弱包含 |
| 未命中任何规则 | `-40` | 强惩罚淘汰 |

#### (2) 季号严格对齐（叠加至标题分，并产出 `seasonMismatch` 标志）

- **目标为剧集且 `targetSeason >= 2`**：
  - 候选季号一致或命中独立季名：`+18`
  - 候选有明确季号且不等于目标季：` -48`，标记 `seasonMismatch = true`
  - 候选无季号（CMS 中多为第 1 季或按年份命名综艺如 `奔跑吧2026`）：
    - 候选标题年份精确等于 `seasonAirYear`：`+18`
    - 候选年份与 `seasonAirYear` 差 `<= 1` 且 `seasonAirYear > firstSeasonYear`：`+14`
    - 若像多季合集包（`expectedTotal > expectedSeason && candEps >= expectedSeason + 10`）：`0`
    - 否则：`-38`，标记 `seasonMismatch = true`（严禁第 2 季自动错绑第 1 季）
- **目标为剧集且 `targetSeason === 1`**：
  - 候选季号为 1：`+12`；候选季号 `> 1`：`-34` 且 `seasonMismatch = true`
  - 候选无季号但年份比第 1 季晚 `>= 2` 年且非多季合集：`-36` 且 `seasonMismatch = true`
- **目标为电影但标题不含续集数字、候选含第 2 季/第 2 部**：`-24`

#### (3) 媒体类型、综艺保护与集数匹配

CMS 分类推断（`inferCmsMediaType`）：
- `variety`：`综艺|大陆综艺|港台综艺|日韩综艺|欧美综艺|真人秀|脱口秀|晚会|访谈`
- `movie`：`电影|动作片|喜剧片|爱情片|科幻片|恐怖片|剧情片|战争片|纪录片|犯罪片|悬疑片|奇幻片|动画电影`
- `tv`：`连续剧|电视剧|国产剧|大陆剧|内地剧|港剧|香港剧|台剧|台湾剧|日剧|韩剧|欧美剧|美剧|泰剧|海外剧|番剧|剧集|少儿|亲子|儿童`
- 歧义类（`动漫|动画片|动画|卡通`）：对 `tv` 返回 `'tv'`，对 `movie` 返回 `''`（不误扣剧场版）。

| 维度 | 条件 | 分值 |
| :--- | :--- | :---: |
| **类型匹配** | CMS 为 `variety` 且目标 `isTargetVarietyShow` | `+12` |
| | CMS 为 `variety` 且目标为 `tv` 但非明确剧情剧（`!isExplicitScriptedShow`，解决 TMDB 国综/韩综常仅标喜剧/音乐） | `0`（不误杀） |
| | CMS 为 `variety`、目标为 `tv` 剧情剧但标题完全一致（`baseTitleScore >= 42`） | `-8`（轻扣） |
| | CMS 为 `variety` 且目标为电影，或目标为剧情剧且 `baseTitleScore < 42` | `-48`（并触发 `isVarietyMismatch`） |
| | CMS 为 `movie`/`tv` 与目标一致 / 相反 | `+10` / `-20` |
| **电影集数** | `candEps <= 3` / `candEps >= 6` | `+12` / `-32` |
| **剧集/综艺集数** | 综艺上下文（`isVarietyContext`）上限放宽为 `expected * 3 + 12`（兼容上/下集+加更+纯享），常规剧集为 `expected + max(4, ceil(expected * 0.25))` | — |
| | 预期已播 `>= 10` 集但候选仅 `1` 集 | `-26` |
| | 非综艺、预期已播 `>= 10` 集但候选 `< floor(aired * 0.5)`（大概率错季/残源） | `-16` |
| | 连载中吻合已播集数（常规 `<= aired + 3`，综艺 `<= aired * 3 + 6`） | `+12` |
| | `2 <= candEps <= upperSeason` | `+10` |
| | 多季合集包 `2 <= candEps <= upperTotal` | `+6` |
| | 非综艺且 `candEps > upperTotal * 2` | `-8` |

#### (4) 年份、演职员、时长与非正片惩罚

| 维度 | 条件 | 分值 |
| :--- | :--- | :---: |
| **年份**（剧集优先比对 `seasonAirYear`） | 差 `0` 年 / 差 `1` 年 | `+18` / `+10` |
| | 电影差 `2` 年 / 差 `>= 3` 年 | `-6` / `-26` |
| | 剧集差 `>= 2` 年（非多季合集包）：第2季+有季年 `-26`；候选更晚 `-20`；候选更早 `-18` | `-18 ~ -26` |
| **演职员重合**（`cast/crew` vs `actors/directors`，去标点小写后长度 `>= 2`） | 命中 `>= 2` 人 / 命中 `1` 人 | `+24` / `+16` |
| **元数据时长** | `0.5 <= actual/expected <= 1.6` | `+8` |
| | `expected >= 60` 且 `actual < 15` 分钟 | `-28` |
| | `actual/expected < 0.3` | `-18` |
| **非正片惩罚** | 候选标题/备注/分类含 `解说|预告|花絮|幕后|短剧|微短剧|剪辑|彩蛋|速看|一口气看完|片花|抢先看|精编版` 且目标标题不含该词 | `-35` |

### 4.3 兜底保护、硬上限与分级阈值

1. **兜底保护**：若 `baseTitleScore >= 40`、无非正片惩罚、`!isVarietyMismatch`，且总分 `< 35`，强制拉回 `35`（待核对），避免误杀导致全空。
2. **硬上限保护**：若 `seasonMismatch` 或 `isVarietyMismatch` 为真且总分 `>= 50`，强制封顶：
   - 综艺误匹配封顶 `25`（直接拒收）
   - 错季封顶 `42`（仅保留在「切换源」待核对，禁止自动播放）
3. **最终分数钳位 `[0, 100]` 与分级**：
   - `>= 70`：`high`（高匹配）
   - `50 ~ 69`：`medium`（匹配，允许自动绑定）
   - `30 ~ 49`：`weak`（待核对，不自动播放）
   - `< 30`：`reject`（不匹配，丢弃）

### 4.4 候选列表排序综合权重（`scoreCandidateForSort`）

过滤掉 `routes.length === 0` 或 `score < 30` 的条目后，按以下综合分降序排列：
- `matchScore * 12`
- 直链源（含非网页线路）：`+5000`（直链绝对优先于纯网页源）
- 已探测失效源：`-8000`（自动沉底）
- 文本画质线索（4K `+60` / 1080P `+45` / 720P `+25`）
- 历史健康延迟加分：`max(0, 60 - round(emaLatencyMs / 50))`

---

## 5. 多阶段流式搜索与多季切换调度（`DetailPage`）

### 5.1 P0 / P1 / P2 三阶段搜索流水线

每次进入详情页或切换影片时递增 `sourceMatchSeq` 作为防竞态取消令牌：

1. **P0（0ms 缓存秒开）**：查 `getCachedSourceMatches(initialTerm)`，若存在候选且排序后 Top1 `matchScore >= 50`，直接绑定播放并异步触发后台 Top 6 实时探活优选。
2. **P1（主标题流式搜索 + 900ms 别名竞速）**：
   - 立即对主标题发起全源流式搜索；每收到一批结果即增量合并、重排。
   - **首播解锁**：流式过程中一旦出现 `matchScore >= 70` 且带直链的片源，立即解除 loading 并绑定播放（不等待慢源超时）。
   - **900ms 竞速补搜**：若主标题搜索发起 `900ms` 后仍未拿到 `>= 70` 高置信直链，等待 `metaPromise` 返回后，按标准化去重提取补搜词并行搜源：
     - `full.title`、`full.originalName`
     - `full.otherNames` 中最多 **3 个中文别名** + **1 个英文别名**（过滤长度 `<2` 或 `>40`）。
3. **P2（中文 2 字前缀兜底补搜）**：
   - 若 P1 全部完成后最高匹配分仍 `< 50`，且 `normalizeTitleForMatch(title)` 为 `>= 4` 字纯中文，自动取前 2 字（如 `以他之名` → `以他`）做一次兜底流式搜索，配合打分器的单字插入子序列容错（`以他之名` ↔ `以他人之名` 得 36 分）召回 CMS 译名增减字片源。
4. **最终决策**：
   - `topScore >= 50`：自动绑定最优源并触发后台 Top 6 实测优选。
   - `30 <= topScore < 50`：不自动错播，提示「未找到高匹配片源，已保留 N 个候选，请点击切换源手动核对」。
   - 无候选：提示「已搜索 N 个点播源，没有找到可用片源」。

### 5.2 多季切换策略（`switchSeason`）

1. 清空旧绑定线路与匹配分缓存，递增 `sourceMatchSeq`。
2. **先拉取目标季 TMDB 分集元数据**：拿到本季独立季名（如 `第二个信号`）、本季首播年份 `seasonAirYear` 与已播集数。
3. **已有候选池复用**：先用历史已搜到的全量原始池 `allRawSources` 按新季重新打分；若 Top1 未失效且 `matchScore >= 65`，直接秒切并后台探活。
4. **按季并发补搜**：若复用池未命中高分，并发搜索去重后的关键词组合：
   - 独立季名（如有）
   - 第 2 季及以上：`${baseTitle} 第${seasonNum}季`、`${baseTitle} 第${中文季号}季`、`${baseTitle}${seasonYear}`（若 `seasonYear > 0`）、`${baseTitle}`
   - 第 1 季综艺：`${baseTitle}${seasonYear}`、`${baseTitle}`
5. **未开播提示**：若仍无 `>= 50` 分源且本季最早 `airDate > now + 1 天`，明确提示「第 N 季尚未开播（预计 YYYY-MM-DD 首播）」。

---

## 6. 实时流探测、真时长校验与分档优选

### 6.1 单源深度探活（`probeSingleSource`）

在拿到候选列表后，对前 **6** 个候选并行探活（打开「切换源」面板时懒探测前 **16** 个）：

1. **首包探测**：
   - `.m3u8` 发 `GET`（超时 2000~2200ms，带同源 `Referer` 与移动端 `User-Agent`）；非 m3u8 发 `Range: bytes=0-4095`。
   - 校验 HTTP `200~399`、响应头非 HTML（不以 `<!doctype html` / `<html` 开头、不含 `<body`）、且 m3u8 必须包含 `#extm3u`。
2. **画质提取**：优先从 Master Playlist 提取 `RESOLUTION=\d+x(\d+)` 最大高度（`>=2160`→4K、`>=1080`→1080P、`>=720`→720P），无则回退到备注/线路名文本推断。
3. **子清单展开**：若为主清单（不含 `#EXTINF`），通过 `extractFirstM3u8VariantUrl` 提取首个变体清单并拉取文本。
4. **首分片可达性校验**：提取第一条 `#EXTINF` 后的媒体分片 URL，发 `Range: bytes=0-1`（1600~1800ms 超时）。**提前拦截索引 200 但分片 403/404 导致的播放黑屏/报错**。
5. **长视频真时长反作弊**：
   - `parseM3u8DurationSeconds` 累加所有 `#EXTINF:<sec>`（过滤 `<=0` 或 `>=3600` 的异常单段）。
   - `isSuspiciousShortDuration(expectedMinutes, actualSeconds)`：当 `expectedMinutes >= 60` 且实测总时长 `> 0` 且 `< Math.min(600, Math.round(expectedMinutes * 60 * 0.25))` 时，判定为预告片/假源，直接标为不可用。

### 6.2 画质 + 速度综合评分与分档优选

- **画质延迟分（`computeQualitySpeedScore`）**：
  - 分辨率分：4K `420` / 1080P `320` / 720P `200` / 未知 `160` / 标清 `60`
  - 延迟分：`Math.max(0, 260 - Math.round(latencyMs / 8))`
- **分档防抢占规则（`autoSelectFastestSource`）**：
  1. 在所有 `ok === true && matchScore >= 50` 的探活结果中找出最高匹配分 `maxValidMatch`。
  2. 仅允许 `matchScore >= maxValidMatch - 10` 的同档候选参与竞速，在同档内选取 `score`（画质+速度）最高者置顶并自动绑定。
  3. 探活失败的源写入 `failedSourceKeys` 并自动沉底至候选列表末尾；若用户已手动选源（`userPickedSource = true`），后台探活仅更新标签，不覆盖用户选择。

---

## 7. 选集对齐、未播拦截与特辑分离

剧集优先以 **TMDB 本季分集元数据** 渲染选集列表，彻底解耦底层 CMS 线路集数命名混乱与缺集波动。

### 7.1 特辑/非正片识别（`isSpecialEpisodeName`）

匹配以下模式者归入独立「先导 / 花絮」栏，不参与正片集号对齐：
- 中文关键词：`先导片|先导|超前企划|超前营业|超前看|花絮|加更|纯享|特辑|彩蛋|预告|幕后|番外|衍生|精华|抢先看|剧透|看点|宣传片|发布会|第0集/话/期`
- 英文标签：`sp\d*|ova\d*|oad\d*|pv\d*|cm\d*|extra|bonus|pilot`

### 7.2 三级集号对齐算法（`findEpisodeIndexInRoute`）

为 TMDB 的第 `epNumber` 集（播出日期 `airDate`）在 CMS 线路中查找播放索引：

1. **第 1 级：精确集/期号匹配**
   - `parseEpisodeNumber` 先剔除 8 位日期（`20261201` / `2026-12-01`），避免将综艺日期误判为集号，再依次匹配 `第N集/话/期`、`S01E02 / EP02`、`N集/话/期`、纯数字 `^0*(\d+)$`。
   - 若综艺拆为上/下集，优先选非下集（`!/(下[集期]?|part\s*2|pt\s*2|\(下\)|（下）)\s*$/i`），下集仅作兜底。
2. **第 2 级：日期命名综艺对齐（`±4 天` 容差）**
   - 从 CMS 集名提取 `YYYY-MM-DD` 或 `YYYYMMDD`，与 TMDB `airDate` 比较绝对时间差 `<= 4 天`；取差值最小者，同差值优先上集/整期。
3. **第 3 级：过滤特辑后的顺序兜底**
   - 过滤全部特辑条目后的第 `epNumber - 1` 项，前提是该项未显式标有其他不同集号（`parsed === -1 || parsed === epNumber`）。

### 7.3 未开播拦截

`isAirDateUnaired(airDate)`：`parseAirDateMs(airDate) > Date.now() + 24 * 60 * 60 * 1000`（预留 1 天时区容差），未开播集置灰并阻止点击播放。

---

## 8. 播放启动、跨源兜底与播放期自动切源容错

### 8.1 点击选集的三级自动回退（`playDisplayEpisode`）

1. 当前片源当前线路直接存在对应 `origIndex` → 直接播放。
2. 在当前片源的其他线路中用 `findEpisodeIndexInRoute` 查找 → 找到即切线路播放。
3. 遍历 `matchedSources` 中所有 `matchScore >= 50` 且未失效的片源，查找包含该集的线路 → 找到即自动切换片源并播放。

### 8.2 播放期预检、网页嗅探与自动切源（`PlayerPage`）

1. **网页播放页拦截与直链嗅探**：
   - 若播放地址疑似网页（`isSuspectedWebUrl`）或预检返回 `text/html`，**先尝试切换至当前源/其他源的直链线路**（`tryAutoSwitchRoute(reason, true)`）。
   - 若无其他直链，抓取前 80KB HTML，用 `extractStreamUrlFromHtml` 按正则提取内嵌 `.m3u8` / `.mp4` 直链并附带 `Referer: pageUrl` 播放。
2. **播放异常自动重试与切源**：
   - 维护 `triedRouteIndices` 与 `triedSourceIndices` 避免死循环。
   - 遇到加载超时（10s/14s）、网络/解码错误或有声无画（4.5s 无首帧），先切请求头/MediaSource 模式重试 1 次；仍失败则调用 `tryAutoSwitchRoute` 按「同源未试直链线路 → 其他源未试直链 → 其余未试线路/源」顺序自动切换，并保留当前播放进度 `currentPositionMs`。

---

## 9. 移植到 Web / Next.js（LibreTV）的改造清单

### 9.1 可直接 1:1 复用的纯 TypeScript 模块

1. **`lib/sourceMatcher.ts`**：直接移植 `SourceMatcher.ets` 全部逻辑（零平台依赖），包含标题标准化、单字插入容错、季/年提取、综艺保护、0~100 打分、M3U8 时长与 Master Playlist 解析。
2. **`lib/episodeMatcher.ts`**：抽离 `DetailPage.ets` 中的 `isSpecialEpisodeName`、`parseEpisodeNumber`、`parseDateFromEpisodeName`、`isPartLowerEpisode`、`findEpisodeIndexInRoute`、`isAirDateUnaired`。
3. **`lib/cmsParser.ts`**：抽离 `CmsClient.ets` 中的 `parsePlayRoutes`、`scorePlayRoute`、`isDirectMediaUrl`、`isSuspectedWebUrl`、`isShortDramaRaw`、`orderSourcesByHealth`。

### 9.2 Web 端（浏览器 + Next.js / Cloudflare Workers）适配要点

| 端侧机制 | Web / LibreTV 适配方案 |
| :--- | :--- |
| **云端别名补全** | 直接复用已部署的 `yingxia-tmdb-worker` 的 `/v1/details`（`otherNames` 已自动含豆瓣别名），确保前端详情模型透传 `otherNames`、`isVariety`、`runtimeMinutes`、`seasons`。 |
| **CMS 并发流式搜索** | 浏览器直连 CMS 常遇 CORS：通过 Next.js API Route（如 `/api/cms/search?source=...&wd=...`）或 SSE/并发 fetch 逐源代理返回，前端即可实现相同的 `searchSourcesStreaming` 增量打分与 `900ms` 竞速补搜。 |
| **M3U8 探活 & 首分片校验** | 同样因浏览器 CORS 限制，建议提供一个轻量代理接口 `/api/probe?url=...`（服务端或 Edge Runtime 执行 2s 超时探活 + Master Playlist 展开 + 首分片 `Range: bytes=0-1` + `#EXTINF` 时长汇总），返回 `{ ok, latencyMs, resolutionHeight, durationSeconds }` 给前端做分档优选。 |
| **播放器自动切源** | 在 `hls.js` / `Artplayer` / `DPlayer` 中监听 `Hls.Events.ERROR`（`fatal === true`）与加载超时定时器（10s），复用 `triedRouteIndices` / `triedSourceIndices` 逻辑自动切换下一可用源并 `video.currentTime = savedTime` 续播。 |
| **健康度与缓存持久化** | `sourceHealthMap` 与 10 分钟 `matchCache` 可直接放在前端内存 Map + `sessionStorage`（或在服务端用内存/KV 共享健康度）。 |
