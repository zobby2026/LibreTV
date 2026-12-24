import { describe, expect, it } from 'vitest';
import { assessSourceMatch } from './source-matcher';

describe('assessSourceMatch (aligned with YingxiaHarmony SourceMatcher.ets)', () => {
  it('年份严重不符且无演职员命中时硬封顶 38 分（禁止自动误绑老剧/翻拍）', () => {
    const res = assessSourceMatch(
      { title: '沙丘', mediaType: 'movie', year: 2021 },
      {
        sourceKey: 's1',
        sourceName: '测试源',
        vodId: '1',
        title: '沙丘',
        typeName: '科幻片',
        year: '1984',
        episodeCount: 1,
      }
    );
    expect(res.yearMismatch).toBe(true);
    expect(res.score).toBeLessThanOrEqual(38);
    expect(res.tier).toBe('weak');
  });

  it('演职员重合时豁免年份严重不符封顶', () => {
    const res = assessSourceMatch(
      { title: '某片', mediaType: 'movie', year: 2024, castNames: ['张三', '李四'] },
      {
        sourceKey: 's1',
        sourceName: '测试源',
        vodId: '2',
        title: '某片',
        typeName: '剧情片',
        year: '2021',
        actor: '张三,李四',
        episodeCount: 1,
      }
    );
    expect(res.yearMismatch).toBe(false);
    expect(res.score).toBeGreaterThanOrEqual(70);
  });

  it('剧集第 2 季严禁自动误绑第 1 季（封顶 42 分）', () => {
    const res = assessSourceMatch(
      { title: '庆余年', mediaType: 'tv', year: 2019 },
      {
        sourceKey: 's1',
        sourceName: '测试源',
        vodId: '3',
        title: '庆余年 第一季',
        typeName: '国产剧',
        year: '2019',
        episodeCount: 46,
      },
      2,
      36,
      45,
      2024
    );
    expect(res.seasonMismatch).toBe(true);
    expect(res.score).toBeLessThanOrEqual(42);
  });

  it('综艺误配电影时硬封顶 25 分', () => {
    const res = assessSourceMatch(
      { title: '测试节目', mediaType: 'movie', year: 2025 },
      {
        sourceKey: 's1',
        sourceName: '测试源',
        vodId: '4',
        title: '测试节目',
        typeName: '大陆综艺',
        year: '2025',
      }
    );
    expect(res.isVarietyMismatch).toBe(true);
    expect(res.score).toBeLessThanOrEqual(25);
  });

  it('支持 4 字及以上中文译名差 1 字插入匹配', () => {
    const res = assessSourceMatch(
      { title: '以他人之名', mediaType: 'movie', year: 2026 },
      {
        sourceKey: 's1',
        sourceName: '测试源',
        vodId: '5',
        title: '以他之名',
        typeName: '悬疑片',
        year: '2026',
        episodeCount: 1,
      }
    );
    expect(res.score).toBeGreaterThanOrEqual(70);
  });

  it('电影续集编号硬校验：复仇者联盟5 严禁误配 雷霆特攻队*（*新复仇者联盟）', () => {
    const res = assessSourceMatch(
      { title: '复仇者联盟5', mediaType: 'movie', year: 2026 },
      {
        sourceKey: 'lz',
        sourceName: '量子资源',
        vodId: '101',
        title: '雷霆特攻队*',
        subTitle: '雷霆特攻队 / 雷霆特工队 / *新复仇者联盟',
        typeName: '动作片',
        year: '2025',
        episodeCount: 1,
      }
    );
    expect(res.sequelMismatch).toBe(true);
    expect(res.score).toBeLessThanOrEqual(25);
    expect(res.tier).toBe('reject');
  });

  it('电影续集编号硬校验：复仇者联盟5 严禁误配 复仇者联盟4：终局之战', () => {
    const res = assessSourceMatch(
      { title: '复仇者联盟5', mediaType: 'movie', year: 2026 },
      {
        sourceKey: 'lz',
        sourceName: '量子资源',
        vodId: '102',
        title: '复仇者联盟4：终局之战',
        typeName: '动作片',
        year: '2019',
        episodeCount: 2,
      }
    );
    expect(res.sequelMismatch).toBe(true);
    expect(res.score).toBeLessThanOrEqual(25);
    expect(res.tier).toBe('reject');
  });

  it('电影续集编号匹配：复仇者联盟5 正常命中 复仇者联盟5：毁灭之日', () => {
    const res = assessSourceMatch(
      { title: '复仇者联盟5', mediaType: 'movie', year: 2026 },
      {
        sourceKey: 'ff',
        sourceName: '非凡资源',
        vodId: '103',
        title: '复仇者联盟5：毁灭之日',
        typeName: '动作片',
        year: '2026',
        episodeCount: 1,
      }
    );
    expect(res.sequelMismatch).toBe(false);
    expect(res.score).toBeGreaterThanOrEqual(70);
    expect(res.tier).toBe('high');
  });
});
