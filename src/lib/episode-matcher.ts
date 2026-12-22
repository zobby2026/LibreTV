/**
 * 剧集 / 综艺选集三级对齐、特辑分离与未开播拦截模块。
 * 移植自 SOURCE_MATCHING_AND_PLAYBACK_SPEC.md §7。
 */

export interface EpisodeLike {
  name: string;
  url: string;
}

const SPECIAL_CN_RE =
  /先导片|先导|超前企划|超前营业|超前看|花絮|加更|纯享|特辑|彩蛋|预告|幕后|番外|衍生|精华|抢先看|剧透|看点|宣传片|发布会|第\s*0\s*[集话期]/;
const SPECIAL_EN_RE = /\b(?:sp\d*|ova\d*|oad\d*|pv\d*|cm\d*|extra|bonus|pilot)\b/i;

export function isSpecialEpisodeName(name: string): boolean {
  const s = (name || '').trim();
  if (!s) return false;
  return SPECIAL_CN_RE.test(s) || SPECIAL_EN_RE.test(s);
}

export function isPartLowerEpisode(name: string): boolean {
  return /(?:下[集期]?|part\s*2|pt\s*2|\(下\)|（下）)\s*$/i.test((name || '').trim());
}

export function parseEpisodeNumber(name: string): number {
  const raw = (name || '').trim();
  if (!raw) return -1;
  // 先剔除 8 位日期，防止把综艺播出日期误判成集号
  const s = raw.replace(/\b(?:19|20)\d{2}[-./]?\d{2}[-./]?\d{2}\b/g, ' ').trim();

  const cn = /第\s*0*(\d+)\s*[集话期]/u.exec(s);
  if (cn) return Number(cn[1]);

  const se = /(?:s\d{1,2}\s*e|ep?)\s*0*(\d+)/i.exec(s);
  if (se) return Number(se[1]);

  const unit = /\b0*(\d+)\s*[集话期]/u.exec(s);
  if (unit) return Number(unit[1]);

  const pure = /^0*(\d+)$/.exec(s);
  if (pure) return Number(pure[1]);

  return -1;
}

export function parseDateFromEpisodeName(name: string): number {
  const s = (name || '').trim();
  const m = /(?:^|[^0-9])((?:19|20)\d{2})[-./]?([01]\d)[-./]?([0-3]\d)(?:[^0-9]|$)/.exec(s);
  if (!m) return NaN;
  const iso = `${m[1]}-${m[2]}-${m[3]}T00:00:00Z`;
  return Date.parse(iso);
}

export function parseAirDateMs(airDate?: string): number {
  if (!airDate) return NaN;
  const s = airDate.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return NaN;
  return Date.parse(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
}

export function isAirDateUnaired(airDate?: string): boolean {
  const ms = parseAirDateMs(airDate);
  if (!Number.isFinite(ms)) return false;
  return ms > Date.now() + 24 * 60 * 60 * 1000;
}

/**
 * 三级集号对齐：
 * 1. 精确集/期号匹配（综艺拆上下集时优先选上集/整期）
 * 2. 日期命名综艺 ±4 天播出日期对齐
 * 3. 过滤特辑后的顺序兜底
 */
export function findEpisodeIndexInRoute(
  episodes: EpisodeLike[],
  epNumber: number,
  airDate?: string
): number {
  if (!Array.isArray(episodes) || episodes.length === 0 || epNumber <= 0) return -1;

  // 第 1 级：精确集/期号
  let fallbackLowerIdx = -1;
  for (let i = 0; i < episodes.length; i += 1) {
    const ep = episodes[i];
    if (isSpecialEpisodeName(ep.name)) continue;
    if (parseEpisodeNumber(ep.name) === epNumber) {
      if (!isPartLowerEpisode(ep.name)) return i;
      if (fallbackLowerIdx < 0) fallbackLowerIdx = i;
    }
  }
  if (fallbackLowerIdx >= 0) return fallbackLowerIdx;

  // 第 2 级：日期命名综艺（±4 天容差）
  const targetMs = parseAirDateMs(airDate);
  if (Number.isFinite(targetMs)) {
    const FOUR_DAYS_MS = 4 * 24 * 60 * 60 * 1000;
    let bestIdx = -1;
    let bestDiff = Infinity;
    let bestIsLower = true;
    for (let i = 0; i < episodes.length; i += 1) {
      const ep = episodes[i];
      if (isSpecialEpisodeName(ep.name)) continue;
      const epMs = parseDateFromEpisodeName(ep.name);
      if (!Number.isFinite(epMs)) continue;
      const diff = Math.abs(epMs - targetMs);
      if (diff > FOUR_DAYS_MS) continue;
      const isLower = isPartLowerEpisode(ep.name);
      if (diff < bestDiff || (diff === bestDiff && bestIsLower && !isLower)) {
        bestDiff = diff;
        bestIdx = i;
        bestIsLower = isLower;
      }
    }
    if (bestIdx >= 0) return bestIdx;
  }

  // 第 3 级：过滤特辑后的顺序兜底
  const regularIndices: number[] = [];
  for (let i = 0; i < episodes.length; i += 1) {
    if (!isSpecialEpisodeName(episodes[i].name)) regularIndices.push(i);
  }
  const seqIdx = regularIndices[epNumber - 1];
  if (seqIdx !== undefined) {
    const parsed = parseEpisodeNumber(episodes[seqIdx].name);
    if (parsed === -1 || parsed === epNumber) return seqIdx;
  }

  return -1;
}
