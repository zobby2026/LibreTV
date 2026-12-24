'use client';

export interface PosterPaint {
  color: string;
  rgb: string;
  isDark: boolean;
}

const DEFAULT_PAINT: PosterPaint = {
  color: '#141414',
  rgb: '20, 20, 20',
  isDark: true,
};

const paintCache = new Map<string, PosterPaint>();

function toHex2(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
}

export function computeIsDark(r: number, g: number, b: number): boolean {
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum < 0.58;
}

function shrinkForSampling(url: string): string {
  return url.replace(/\/t\/p\/(original|w1280|w780|w500|w342)\//, '/t/p/w185/');
}

/**
 * 浏览器端离屏 Canvas 海报主色调取色器（复刻 PaletteExtractor.ets）：
 * - 缩放至 24x36 仅采样底部 22 行，结合垂直衰减权重与饱和度加权分桶
 * - 将结果压暗至影院背景安全亮度区间，防止浅色海报冲淡暗黑影院可读性
 */
export async function extractPosterPaint(
  rawUrl: string,
  options?: { pure?: boolean }
): Promise<PosterPaint> {
  const pure = Boolean(options?.pure);
  const clean = (rawUrl || '').trim();
  if (!clean || typeof window === 'undefined' || typeof document === 'undefined') {
    return DEFAULT_PAINT;
  }

  const cacheKey = pure ? `pure::${clean}` : clean;
  const cached = paintCache.get(cacheKey);
  if (cached) return cached;

  const sampleUrl = shrinkForSampling(clean);

  return new Promise<PosterPaint>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    const finish = (paint: PosterPaint) => {
      if (paintCache.size > 200) {
        const firstKey = paintCache.keys().next().value;
        if (firstKey) paintCache.delete(firstKey);
      }
      paintCache.set(cacheKey, paint);
      resolve(paint);
    };

    const timer = window.setTimeout(() => finish(DEFAULT_PAINT), 3500);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const w = 24;
        const h = 36;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish(DEFAULT_PAINT);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;

        const bins = new Array<{ w: number; r: number; g: number; b: number }>(216);
        const rows = Math.min(22, h);
        const startY = h - rows;

        for (let y = startY; y < h; y += 1) {
          const localY = y - startY;
          const verticalWeight = Math.max(0.2, 1.0 - localY / 45.0);
          for (let x = 0; x < w; x += 1) {
            const idx = (y * w + x) * 4;
            const a = data[idx + 3];
            if (a < 128) continue;
            const r = data[idx] / 255;
            const g = data[idx + 1] / 255;
            const b = data[idx + 2] / 255;
            const high = Math.max(r, g, b);
            const low = Math.min(r, g, b);
            if (high <= 0.055 || low >= 0.88) continue;

            const sat = high > 0 ? (high - low) / high : 0;
            const weight = (0.35 + sat * 1.65) * verticalWeight;

            const rb = Math.min(5, Math.floor(r * 6));
            const gb = Math.min(5, Math.floor(g * 6));
            const bb = Math.min(5, Math.floor(b * 6));
            const bi = rb * 36 + gb * 6 + bb;
            const slot = bins[bi];
            if (slot) {
              slot.w += weight;
              slot.r += data[idx] * weight;
              slot.g += data[idx + 1] * weight;
              slot.b += data[idx + 2] * weight;
            } else {
              bins[bi] = {
                w: weight,
                r: data[idx] * weight,
                g: data[idx + 1] * weight,
                b: data[idx + 2] * weight,
              };
            }
          }
        }

        let best: { w: number; r: number; g: number; b: number } | null = null;
        for (const b of bins) {
          if (b && (!best || b.w > best.w)) best = b;
        }

        if (!best || best.w <= 0) {
          finish(DEFAULT_PAINT);
          return;
        }

        // 严格对齐 YingxiaHarmony PaletteExtractor.ets：pure=true 直接返回采样主色，不混黑底
        const rawR = best.r / best.w;
        const rawG = best.g / best.w;
        const rawB = best.b / best.w;
        const mix = pure ? 1.0 : 0.34;
        const r = Math.round(rawR * mix + 11 * (1 - mix));
        const g = Math.round(rawG * mix + 12 * (1 - mix));
        const b = Math.round(rawB * mix + 16 * (1 - mix));

        finish({
          color: `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`,
          rgb: `${r}, ${g}, ${b}`,
          isDark: computeIsDark(r, g, b),
        });
      } catch {
        finish(DEFAULT_PAINT);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(DEFAULT_PAINT);
    };

    img.src = sampleUrl;
  });
}
