import { describe, expect, it } from 'vitest';
import { formatFinishEtaCopy } from './finish-eta';

function localMs(y: number, m: number, d: number, hh: number, mm: number): number {
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

describe('formatFinishEtaCopy', () => {
  it('无有效总时长或剩余 <= 0 时返回空串（回退单行）', () => {
    const now = localMs(2026, 12, 25, 20, 0);
    expect(formatFinishEtaCopy({ isContinue: false, isTv: false, isLastEpisode: true, totalMs: 0, positionMs: 0 }, now)).toBe('');
    expect(formatFinishEtaCopy({ isContinue: true, isTv: false, isLastEpisode: true, totalMs: 60_000, positionMs: 60_000 }, now)).toBe('');
  });

  it('续播快看完：电影或最后一集', () => {
    const now = localMs(2026, 12, 25, 21, 0);
    expect(
      formatFinishEtaCopy(
        { isContinue: true, isTv: false, isLastEpisode: true, totalMs: 120 * 60_000, positionMs: 110 * 60_000 },
        now
      )
    ).toBe('马上大结局，21:10 就能收工');
    expect(
      formatFinishEtaCopy(
        { isContinue: true, isTv: true, isLastEpisode: true, totalMs: 45 * 60_000, positionMs: 30 * 60_000 },
        now
      )
    ).toBe('马上大结局，21:15 就能收工');
  });

  it('续播快看完：剧集非最后一集', () => {
    const now = localMs(2026, 12, 25, 21, 0);
    expect(
      formatFinishEtaCopy(
        { isContinue: true, isTv: true, isLastEpisode: false, totalMs: 45 * 60_000, positionMs: 35 * 60_000 },
        now
      )
    ).toBe('再看一会儿，21:10 看完本集');
  });

  it('覆盖全天各时段与跨天档位', () => {
    // 清晨/上午 06:00 - 11:59
    expect(formatFinishEtaCopy({ isContinue: false, isTv: false, isLastEpisode: true, totalMs: 30 * 60_000, positionMs: 0 }, localMs(2026, 12, 25, 8, 0))).toBe('大早上追剧？08:30 看完');
    // 午间 12:00 - 13:59
    expect(formatFinishEtaCopy({ isContinue: false, isTv: false, isLastEpisode: true, totalMs: 30 * 60_000, positionMs: 0 }, localMs(2026, 12, 25, 12, 15))).toBe('摸鱼片刻，12:45 刚好散场');
    // 下午 14:00 - 17:59
    expect(formatFinishEtaCopy({ isContinue: false, isTv: false, isLastEpisode: true, totalMs: 60 * 60_000, positionMs: 0 }, localMs(2026, 12, 25, 15, 0))).toBe('偷得半日闲，16:00 看完');
    // 傍晚/晚饭档 18:00 - 21:59
    expect(formatFinishEtaCopy({ isContinue: false, isTv: false, isLastEpisode: true, totalMs: 45 * 60_000, positionMs: 0 }, localMs(2026, 12, 25, 19, 0))).toBe('电子榨菜就位，19:45 看完');
    // 晚间档 22:00 - 23:29
    expect(formatFinishEtaCopy({ isContinue: false, isTv: false, isLastEpisode: true, totalMs: 60 * 60_000, positionMs: 0 }, localMs(2026, 12, 25, 22, 0))).toBe('再看一集，23:00 前睡还来得及');
    // 深夜 >= 23:30 当天
    expect(formatFinishEtaCopy({ isContinue: false, isTv: false, isLastEpisode: true, totalMs: 20 * 60_000, positionMs: 0 }, localMs(2026, 12, 25, 23, 20))).toBe('看完明天起不来 · 23:40');
    // 凌晨 次日 00:00 - 02:59
    expect(formatFinishEtaCopy({ isContinue: false, isTv: false, isLastEpisode: true, totalMs: 90 * 60_000, positionMs: 0 }, localMs(2026, 12, 25, 23, 30))).toBe('看完明天起不来 · 次日 01:00');
    // 通宵档 次日 03:00 - 05:59
    expect(formatFinishEtaCopy({ isContinue: false, isTv: false, isLastEpisode: true, totalMs: 4 * 60 * 60_000, positionMs: 0 }, localMs(2026, 12, 25, 23, 30))).toBe('修仙警告，次日 03:30 天都亮了');
    // 其他跨天 次日 >= 06:00
    expect(formatFinishEtaCopy({ isContinue: false, isTv: false, isLastEpisode: true, totalMs: 8 * 60 * 60_000, positionMs: 0 }, localMs(2026, 12, 25, 23, 30))).toBe('跨夜大片，次日 07:30 才散场');
  });
});
