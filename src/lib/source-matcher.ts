/**
 * 片源匹配打分引擎（0~100 分）与 M3U8 解析/时长反作弊工具。
 * 移植自 YingxiaHarmony SourceMatcher（SOURCE_MATCHING_AND_PLAYBACK_SPEC.md §4 / §6）。
 */

export type MatchTier = 'high' | 'medium' | 'weak' | 'reject';

export interface MatchTarget {
  title: string;
  originalName?: string;
  otherNames?: string[];
  mediaType: 'movie' | 'tv';
  isVariety?: boolean;
  genres?: string[];
  year?: number;
  runtimeMinutes?: number;
  castNames?: string[];
  crewNames?: string[];
  totalEpisodeCount?: number;
}

export interface MatchCandidate {
  sourceKey: string;
  sourceName: string;
  vodId: string;
  title: string;
  subTitle?: string;
  typeName?: string;
  year?: string;
  remarks?: string;
  actor?: string;
  director?: string;
  durationMinutes?: number;
  episodeCount?: number;
  hasDirectRoute?: boolean;
  emaLatencyMs?: number;
  failed?: boolean;
}

export interface MatchAssessment {
  score: number;
  tier: MatchTier;
  label: string;
  yearMismatch: boolean;
  seasonMismatch: boolean;
  sequelMismatch?: boolean;
  isVarietyMismatch: boolean;
  baseTitleScore: number;
}

const CN_DIGITS: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parseChineseNumber(raw: string): number {
  const s = raw.trim();
  if (/^\d+$/.test(s)) return Number(s);
  if (s === '十') return 10;
  if (s.includes('十')) {
    const [tensRaw, onesRaw] = s.split('十');
    const tens = tensRaw ? (CN_DIGITS[tensRaw] ?? 0) : 1;
    const ones = onesRaw ? (CN_DIGITS[onesRaw] ?? 0) : 0;
    return tens * 10 + ones;
  }
  return CN_DIGITS[s] ?? -1;
}

export function extractTitleYear(title: string): number {
  const m = /(?:^|[^0-9])(19\d{2}|20\d{2})(?:年|季)?\s*[)）\]】]?$/u.exec(title.trim());
  return m ? Number(m[1]) : 0;
}

export function extractSeasonNumber(title: string): number {
  const trimmed = title.trim();
  if (!trimmed) return -1;

  const cnMatch = /第\s*([0-9]+|[一二两三四五六七八九十]{1,3})\s*[季部]/u.exec(trimmed);
  if (cnMatch) {
    const n = parseChineseNumber(cnMatch[1]);
    if (n >= 1 && n <= 29) return n;
  }

  const enMatch = /(?:season|s)\s*0*(\d{1,2})\b/i.exec(trimmed);
  if (enMatch) {
    const n = Number(enMatch[1]);
    if (n >= 1 && n <= 29) return n;
  }

  // 先剔除末尾 4 位年份，避免将「奔跑吧2026」误判为季号
  const withoutYear = trimmed.replace(/\s*[（(\[]?\s*(?:19\d{2}|20\d{2})年?\s*[）)\]]?\s*$/u, '');
  const spaceNum = /\s([12]\d|[2-9])$/u.exec(withoutYear);
  if (spaceNum) return Number(spaceNum[1]);

  const cjkNum = /[\u4e00-\u9fa5]([12]\d|[2-9])$/u.exec(withoutYear);
  if (cjkNum) return Number(cjkNum[1]);

  return -1;
}

/** 提取电影续集编号（兼容「复仇者联盟5」「复仇者联盟5：毁灭之日」「沙丘2」「速度与激情9」） */
export function extractSequelNumber(title: string): number {
  const head = (title || '').trim().split(/[:：\-—–]/)[0]?.trim() || '';
  if (!head) return -1;
  const direct = extractSeasonNumber(head);
  if (direct >= 2) return direct;
  const latinEnd = /[a-z]\s*([12]\d|[2-9])$/i.exec(head);
  if (latinEnd) return Number(latinEnd[1]);
  return -1;
}

const EDITION_SUFFIX_RE =
  /(?:中文版|国语版|粤语版|英文版|英语版|日语版|韩语版|原声版|普通话版|普通话|国语|粤语|中配|全集|完整版|未删减版|无删减|高清版|蓝光版|修复版|纯享版|加更版|会员版|尊享版)/gi;

export function normalizeTitleForMatch(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLowerCase()
    .replace(/第\s*(?:[0-9]+|[一二两三四五六七八九十]{1,3})\s*[季部]/gu, '')
    .replace(/\b(?:season|s)\s*0*\d{1,2}\b/gi, '')
    .replace(/[（(\[]?\s*(?:19\d{2}|20\d{2})年?\s*[）)\]]?\s*$/u, '')
    .replace(/([\u4e00-\u9fa5])(?:[12]\d|[2-9])$/u, '$1')
    .replace(EDITION_SUFFIX_RE, '')
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

const PURE_CJK_RE = /^[\u4e00-\u9fa5]+$/u;

function isOneCharInsertionSubsequence(a: string, b: string): boolean {
  if (!PURE_CJK_RE.test(a) || !PURE_CJK_RE.test(b)) return false;
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) !== 1) return false;
  const [shortStr, longStr] = a.length < b.length ? [a, b] : [b, a];
  let i = 0;
  let j = 0;
  while (i < shortStr.length && j < longStr.length) {
    if (shortStr[i] === longStr[j]) i += 1;
    j += 1;
  }
  return i === shortStr.length;
}

export function inferCmsMediaType(
  typeName: string | undefined,
  targetType: 'movie' | 'tv'
): 'variety' | 'movie' | 'tv' | '' {
  const t = (typeName || '').trim();
  if (!t) return '';
  if (/综艺|大陆综艺|港台综艺|日韩综艺|欧美综艺|真人秀|脱口秀|晚会|访谈/.test(t)) {
    return 'variety';
  }
  if (/电影|动作片|喜剧片|爱情片|科幻片|恐怖片|剧情片|战争片|纪录片|犯罪片|悬疑片|奇幻片|动画电影/.test(t)) {
    return 'movie';
  }
  if (/连续剧|电视剧|国产剧|大陆剧|内地剧|港剧|香港剧|台剧|台湾剧|日剧|韩剧|欧美剧|美剧|泰剧|海外剧|番剧|剧集|少儿|亲子|儿童/.test(t)) {
    return 'tv';
  }
  if (/动漫|动画片|动画|卡通/.test(t)) {
    return targetType === 'tv' ? 'tv' : '';
  }
  return '';
}

function isTargetVarietyShow(target: MatchTarget): boolean {
  if (target.isVariety) return true;
  return (target.genres || []).some((g) => /综艺|真人秀|脱口秀|Reality|Talk/i.test(g));
}

function isExplicitScriptedShow(target: MatchTarget): boolean {
  return (target.genres || []).some((g) =>
    /剧情|动作|冒险|科幻|悬疑|犯罪|恐怖|惊悚|战争|历史|奇幻|爱情|Drama|Crime|Sci-Fi|Mystery/i.test(g)
  );
}

function scoreTitlePair(
  tRaw: string,
  cRaw: string,
  isPrimaryTarget: boolean,
  isPrimaryCandidate: boolean
): number {
  const tLower = tRaw.trim().toLowerCase();
  const cLower = cRaw.trim().toLowerCase();
  if (!tLower || !cLower) return -40;

  if (tLower === cLower) {
    return isPrimaryTarget && isPrimaryCandidate ? 46 : 44;
  }

  const tNorm = normalizeTitleForMatch(tRaw);
  const cNorm = normalizeTitleForMatch(cRaw);
  if (!tNorm || !cNorm) return -40;

  if (tNorm === cNorm) {
    return isPrimaryTarget && isPrimaryCandidate ? 44 : 42;
  }

  if (isOneCharInsertionSubsequence(tNorm, cNorm)) {
    return 36;
  }

  const minLen = Math.min(tNorm.length, cNorm.length);
  const maxLen = Math.max(tNorm.length, cNorm.length);
  const ratio = maxLen > 0 ? minLen / maxLen : 0;

  if (tNorm.length > 3) {
    if (cNorm.includes(tNorm) || tNorm.includes(cNorm)) {
      if (minLen >= 2 && ratio >= 0.55) return 30;
      if (minLen >= 3) return 14;
    }
  } else if (minLen >= 2 && ratio >= 0.65) {
    // 短剧名仅允许前缀包含，避免「心动的信号」误配「信号」
    if (cNorm.startsWith(tNorm) || tNorm.startsWith(cNorm)) return 24;
  }

  return -40;
}

function splitPeopleNames(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,，/、;|]+/)
    .map((s) => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, ''))
    .filter((s) => s.length >= 2);
}

const NON_FEATURE_RE =
  /解说|预告|花絮|幕后|短剧|微短剧|剪辑|彩蛋|速看|一口气看完|片花|抢先看|精编版/;

export function assessSourceMatch(
  target: MatchTarget,
  candidate: MatchCandidate,
  preferredSeason = 1,
  seasonEpisodeCount = 0,
  seasonAvgRuntime = 0,
  seasonAirYear = 0,
  seasonName = '',
  airedEpisodeCount = 0
): MatchAssessment {
  const base = 18;
  const targetTitles: Array<{ text: string; primary: boolean }> = [
    { text: target.title, primary: true },
  ];
  if (target.originalName) targetTitles.push({ text: target.originalName, primary: false });
  for (const alias of target.otherNames || []) {
    if (alias && alias.trim()) targetTitles.push({ text: alias.trim(), primary: false });
  }
  const cleanSeasonName =
    seasonName && !/^(?:第\s*\d+\s*季|season\s*\d+)$/i.test(seasonName.trim())
      ? seasonName.trim()
      : '';
  if (cleanSeasonName) targetTitles.push({ text: cleanSeasonName, primary: false });

  const candidateTitles: Array<{ text: string; primary: boolean }> = [
    { text: candidate.title, primary: true },
  ];
  if (candidate.subTitle) {
    for (const sub of candidate.subTitle.split(/[,，/、;|]+/)) {
      if (sub.trim()) candidateTitles.push({ text: sub.trim(), primary: false });
    }
  }

  // (1) 标题相似度
  let baseTitleScore = -40;
  for (const t of targetTitles) {
    for (const c of candidateTitles) {
      const s = scoreTitlePair(t.text, c.text, t.primary, c.primary);
      if (s > baseTitleScore) baseTitleScore = s;
    }
  }

  let score = base + baseTitleScore;
  let seasonMismatch = false;
  let sequelMismatch = false;
  let isVarietyMismatch = false;

  // 电影续集数字硬校验：避免「复仇者联盟5」被剥掉数字后误配「*新复仇者联盟（雷霆特攻队*）」或「复仇者联盟4」
  if (target.mediaType === 'movie') {
    const targetSequel = extractSequelNumber(target.title);
    if (targetSequel >= 2) {
      const candHasSameSequel = candidateTitles.some(
        (c) => extractSequelNumber(c.text) === targetSequel
      );
      if (!candHasSameSequel) {
        sequelMismatch = true;
      }
    }
  }

  const firstSeasonYear = target.year || 0;
  const targetYear = target.mediaType === 'tv' && seasonAirYear > 0 ? seasonAirYear : firstSeasonYear;
  const candTitleYear = extractTitleYear(candidate.title);
  const candYear = Number(candidate.year) || candTitleYear || 0;
  const candSeason = extractSeasonNumber(candidate.title);
  const candEps = candidate.episodeCount || 0;
  const expectedSeason = seasonEpisodeCount > 0 ? seasonEpisodeCount : 0;
  const expectedTotal = target.totalEpisodeCount || 0;
  const isMultiSeasonPack = expectedTotal > expectedSeason && candEps >= expectedSeason + 10;

  // (2) 季号严格对齐
  if (target.mediaType === 'tv') {
    const hitSeasonName =
      cleanSeasonName.length >= 2 &&
      normalizeTitleForMatch(candidate.title).includes(normalizeTitleForMatch(cleanSeasonName));

    if (preferredSeason >= 2) {
      if (candSeason === preferredSeason || hitSeasonName) {
        score += 18;
      } else if (candSeason > 0 && candSeason !== preferredSeason) {
        score -= 48;
        seasonMismatch = true;
      } else if (seasonAirYear > 0 && candTitleYear === seasonAirYear) {
        score += 18;
      } else if (
        seasonAirYear > 0 &&
        candTitleYear > 0 &&
        Math.abs(candTitleYear - seasonAirYear) <= 1 &&
        seasonAirYear > firstSeasonYear
      ) {
        score += 14;
      } else if (isMultiSeasonPack) {
        // 合集包不扣分也不加分
      } else {
        score -= 38;
        seasonMismatch = true;
      }
    } else if (preferredSeason === 1) {
      if (candSeason === 1) {
        score += 12;
      } else if (candSeason > 1) {
        score -= 34;
        seasonMismatch = true;
      } else if (
        candSeason < 0 &&
        firstSeasonYear > 0 &&
        candTitleYear >= firstSeasonYear + 2 &&
        !isMultiSeasonPack
      ) {
        score -= 36;
        seasonMismatch = true;
      }
    }
  } else if (
    extractSeasonNumber(target.title) < 0 &&
    (candSeason >= 2 || /第\s*[2二两]\s*[季部]/u.test(candidate.title))
  ) {
    score -= 24;
  }

  // (3) 媒体类型、综艺保护与集数匹配
  const cmsType = inferCmsMediaType(candidate.typeName, target.mediaType);
  const targetIsVariety = isTargetVarietyShow(target);
  const isVarietyContext = targetIsVariety || cmsType === 'variety';

  if (cmsType === 'variety') {
    if (targetIsVariety) {
      score += 12;
    } else if (target.mediaType === 'tv' && !isExplicitScriptedShow(target)) {
      // TMDB 国综/韩综常只标喜剧/音乐，不误杀
    } else if (target.mediaType === 'tv' && baseTitleScore >= 42) {
      score -= 8;
    } else {
      score -= 48;
      isVarietyMismatch = true;
    }
  } else if (cmsType === 'movie' || cmsType === 'tv') {
    if (cmsType === target.mediaType) score += 10;
    else score -= 20;
  }

  // 对齐 YingxiaHarmony：剧集标题精准匹配时，只有电影或低匹配度脚本剧才判综艺误配
  if (
    cmsType === 'variety' &&
    !targetIsVariety &&
    (target.mediaType === 'movie' || (isExplicitScriptedShow(target) && baseTitleScore < 42))
  ) {
    isVarietyMismatch = true;
  }

  if (candEps > 0) {
    if (target.mediaType === 'movie') {
      if (candEps <= 3) score += 12;
      else if (candEps >= 6) score -= 32;
    } else if (expectedSeason > 0 || airedEpisodeCount > 0) {
      const refCount = expectedSeason > 0 ? expectedSeason : airedEpisodeCount;
      const upperSeason = isVarietyContext
        ? refCount * 3 + 12
        : refCount + Math.max(4, Math.ceil(refCount * 0.25));
      const upperTotal = expectedTotal > 0 ? expectedTotal : refCount;

      if (airedEpisodeCount >= 10 && candEps === 1) {
        score -= 26;
      } else if (!isVarietyContext && airedEpisodeCount >= 10 && candEps < Math.floor(airedEpisodeCount * 0.5)) {
        score -= 16;
      } else if (
        airedEpisodeCount > 0 &&
        candEps <= (isVarietyContext ? airedEpisodeCount * 3 + 6 : airedEpisodeCount + 3)
      ) {
        score += 12;
      } else if (candEps >= 2 && candEps <= upperSeason) {
        score += 10;
      } else if (isMultiSeasonPack && candEps <= upperTotal) {
        score += 6;
      } else if (!isVarietyContext && candEps > upperTotal * 2) {
        score -= 8;
      }
    }
  }

  // (4) 演职员重合验证（先于年份硬冲突判断，命中演职员可豁免年份严重不符）
  let peopleScore = 0;
  const targetPeople = new Set(
    [...(target.castNames || []), ...(target.crewNames || [])]
      .map((n) => n.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, ''))
      .filter((n) => n.length >= 2)
  );
  if (targetPeople.size > 0) {
    const candPeople = [
      ...splitPeopleNames(candidate.actor),
      ...splitPeopleNames(candidate.director),
    ];
    const matched = new Set(candPeople.filter((p) => targetPeople.has(p))).size;
    if (matched >= 2) peopleScore = 24;
    else if (matched === 1) peopleScore = 16;
  }
  score += peopleScore;

  // (5) 年份匹配（严格对齐 YingxiaHarmony SourceMatcher.ets）
  let yearMismatch = false;
  if (targetYear > 0 && candYear > 0) {
    const diff = Math.abs(candYear - targetYear);
    if (diff >= 2 && peopleScore === 0) {
      const multiSeasonLater = target.mediaType === 'tv' && isMultiSeasonPack && candYear > targetYear;
      if (!multiSeasonLater) {
        yearMismatch = true;
      }
    }

    if (diff === 0) score += 18;
    else if (diff === 1) score += 10;
    else if (target.mediaType === 'movie') {
      score += diff === 2 ? -12 : -36;
    } else if (isMultiSeasonPack && candYear > targetYear) {
      // 多季合集包不扣分
    } else if (peopleScore > 0) {
      score -= 12;
    } else if (preferredSeason >= 2 && seasonAirYear > 0) {
      score -= 42;
    } else if (candYear < targetYear) {
      score -= 42;
    } else {
      score -= 38;
    }
  }

  // (6) 元数据时长校验
  const expectedRuntime = seasonAvgRuntime > 0 ? seasonAvgRuntime : target.runtimeMinutes || 0;
  const actualRuntime = candidate.durationMinutes || 0;
  if (expectedRuntime > 0 && actualRuntime > 0) {
    const ratio = actualRuntime / expectedRuntime;
    if (ratio >= 0.5 && ratio <= 1.6) score += 8;
    else if (expectedRuntime >= 60 && actualRuntime < 15) score -= 28;
    else if (ratio < 0.3) score -= 18;
  }

  // (7) 非正片惩罚
  const candMeta = `${candidate.title} ${candidate.remarks || ''} ${candidate.typeName || ''}`;
  const hasPenalty = NON_FEATURE_RE.test(candMeta) && !NON_FEATURE_RE.test(target.title);
  if (hasPenalty) score -= 35;

  // 兜底保护：仅当标题高度一致且无非正片/综艺/年份硬冲突时，保留到待核对（35 分）
  if (baseTitleScore >= 40 && !hasPenalty && !isVarietyMismatch && !yearMismatch && score < 35) {
    score = 35;
  }

  // 硬封顶：续集编号不符、综艺误匹配、季号不匹配、年份严重不符一律禁止自动绑定或跨源偷跳
  if ((sequelMismatch || isVarietyMismatch) && score > 25) {
    score = 25;
  } else if ((seasonMismatch || yearMismatch) && score >= 50) {
    score = yearMismatch ? 38 : 42;
  } else if (baseTitleScore < 42 && yearMismatch && score > 35) {
    score = 35;
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  const tier: MatchTier =
    finalScore >= 70 ? 'high' : finalScore >= 50 ? 'medium' : finalScore >= 30 ? 'weak' : 'reject';
  const label =
    tier === 'high' ? '高匹配' : tier === 'medium' ? '匹配' : tier === 'weak' ? '待核对' : '不匹配';

  return {
    score: finalScore,
    tier,
    label,
    yearMismatch,
    seasonMismatch,
    sequelMismatch,
    isVarietyMismatch,
    baseTitleScore,
  };
}

function qualityTextHint(remarks?: string, routeName?: string): number {
  const s = `${remarks || ''} ${routeName || ''}`.toUpperCase();
  if (/4K|2160P|UHD/.test(s)) return 60;
  if (/1080P|FHD|蓝光|超清/.test(s)) return 45;
  if (/720P|HD|高清/.test(s)) return 25;
  return 0;
}

export function scoreCandidateForSort(
  assessment: MatchAssessment,
  candidate: MatchCandidate,
  topRouteName?: string
): number {
  const directBonus = candidate.hasDirectRoute !== false ? 5000 : 0;
  const failPenalty = candidate.failed ? -8000 : 0;
  const qualityBonus = qualityTextHint(candidate.remarks, topRouteName);
  const latencyBonus =
    candidate.emaLatencyMs && candidate.emaLatencyMs > 0
      ? Math.max(0, 60 - Math.round(candidate.emaLatencyMs / 50))
      : 0;
  return assessment.score * 12 + directBonus + failPenalty + qualityBonus + latencyBonus;
}

export function extractMaxM3u8Height(content: string): number {
  let maxH = 0;
  const re = /RESOLUTION=\d+x(\d+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const h = Number(m[1]);
    if (Number.isFinite(h) && h > maxH) maxH = h;
  }
  return maxH;
}

export function extractFirstM3u8VariantUrl(masterContent: string, baseUrl: string): string {
  const lines = masterContent.split(/\r?\n/);
  let bestUrl = '';
  let bestHeight = -1;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF')) continue;
    const hMatch = /RESOLUTION=\d+x(\d+)/i.exec(line);
    const height = hMatch ? Number(hMatch[1]) : 0;
    for (let j = i + 1; j < lines.length; j += 1) {
      const next = lines[j].trim();
      if (!next || next.startsWith('#')) continue;
      if (height > bestHeight) {
        bestHeight = height;
        try {
          bestUrl = new URL(next, baseUrl).toString();
        } catch {
          bestUrl = '';
        }
      }
      break;
    }
  }
  return bestUrl;
}

export function extractFirstSegmentUrl(playlistContent: string, baseUrl: string): string {
  const lines = playlistContent.split(/\r?\n/);
  let sawExtinf = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      sawExtinf = true;
      continue;
    }
    if (sawExtinf && !line.startsWith('#')) {
      try {
        return new URL(line, baseUrl).toString();
      } catch {
        return '';
      }
    }
  }
  return '';
}

export function parseM3u8DurationSeconds(content: string): number {
  let total = 0;
  const re = /#EXTINF:\s*([0-9]+(?:\.[0-9]+)?)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    const sec = Number(m[1]);
    if (Number.isFinite(sec) && sec > 0 && sec < 3600) {
      total += sec;
    }
  }
  return Math.round(total);
}

export function isSuspiciousShortDuration(expectedMinutes: number, actualSeconds: number): boolean {
  if (!expectedMinutes || expectedMinutes < 60 || actualSeconds <= 0) return false;
  const threshold = Math.min(600, Math.round(expectedMinutes * 60 * 0.25));
  return actualSeconds < threshold;
}

export function computeQualitySpeedScore(resolutionHeight: number, latencyMs: number): number {
  const resScore =
    resolutionHeight >= 2160
      ? 420
      : resolutionHeight >= 1080
        ? 320
        : resolutionHeight >= 720
          ? 200
          : resolutionHeight > 0
            ? 60
            : 160;
  const latScore = Math.max(0, 260 - Math.round(Math.max(0, latencyMs) / 8));
  return resScore + latScore;
}
