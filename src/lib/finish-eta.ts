/**
 * 详情页主播放按钮第 2 行「预计几点看完」文案计算。
 * 与 YingxiaHarmony DetailPage 规则 1:1 对齐。
 */

export interface PrimaryPlayEtaTarget {
  isContinue: boolean;
  isTv: boolean;
  isLastEpisode: boolean;
  totalMs: number;
  positionMs: number;
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isNextCalendarDay(now: Date, finish: Date): boolean {
  return (
    finish.getFullYear() !== now.getFullYear() ||
    finish.getMonth() !== now.getMonth() ||
    finish.getDate() !== now.getDate()
  );
}

/**
 * 返回主播放按钮第 2 行文案；无有效总时长或剩余 <= 0 时返回空串（回退单行按钮）。
 */
export function formatFinishEtaCopy(target: PrimaryPlayEtaTarget, nowMs: number): string {
  const { isContinue, isTv, isLastEpisode, totalMs, positionMs } = target;
  if (!Number.isFinite(totalMs) || totalMs <= 0) return '';
  const safePos = Number.isFinite(positionMs) && positionMs > 0 ? positionMs : 0;
  const remainingMs = totalMs - safePos;
  if (remainingMs <= 0) return '';

  const now = new Date(nowMs);
  const finish = new Date(nowMs + remainingMs);
  const hhmm = `${pad2(finish.getHours())}:${pad2(finish.getMinutes())}`;
  const nextDay = isNextCalendarDay(now, finish);

  // 续播 · 快看完（剩余 <= 15 分钟）
  if (isContinue && safePos > 0 && remainingMs <= FIFTEEN_MINUTES_MS) {
    if (!isTv || isLastEpisode) {
      return `马上大结局，${hhmm} 就能收工`;
    }
    return `再看一会儿，${hhmm} 看完本集`;
  }

  const mins = finish.getHours() * 60 + finish.getMinutes();

  if (nextDay) {
    if (mins < 3 * 60) {
      return `看完明天起不来 · 次日 ${hhmm}`;
    }
    if (mins < 6 * 60) {
      return `修仙警告，次日 ${hhmm} 天都亮了`;
    }
    return `跨夜大片，次日 ${hhmm} 才散场`;
  }

  if (mins >= 23 * 60 + 30) {
    return `看完明天起不来 · ${hhmm}`;
  }
  if (mins >= 22 * 60) {
    return `再看一集，${hhmm} 前睡还来得及`;
  }
  if (mins >= 18 * 60) {
    return `电子榨菜就位，${hhmm} 看完`;
  }
  if (mins >= 14 * 60) {
    return `偷得半日闲，${hhmm} 看完`;
  }
  if (mins >= 12 * 60) {
    return `摸鱼片刻，${hhmm} 刚好散场`;
  }
  if (mins >= 6 * 60) {
    return `大早上追剧？${hhmm} 看完`;
  }
  if (mins >= 3 * 60) {
    return `修仙警告，${hhmm} 天都亮了`;
  }
  return `看完明天起不来 · ${hhmm}`;
}
