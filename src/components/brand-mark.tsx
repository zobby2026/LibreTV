import { SITE_NAME, SITE_NAME_PREFIX, SITE_NAME_SUFFIX } from '@/lib/brand';
import { cn } from '@/lib/utils';

/**
 * 站点 Logo：Cue Reel 金色胶片 C 盘 + 放映播放三角（透明底，直接复用 Harmony 原版 startIcon）。
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/cuereel-mark.png"
      alt={SITE_NAME}
      className={cn('object-contain select-none', className)}
      decoding="async"
      draggable={false}
    />
  );
}

/**
 * 全站统一的站点名称字标「Cue Reel」：
 * 统一采用现代无衬线字体栈与字重，避免顶栏、播放器封面各自字体割裂。
 */
export function BrandWordmark({
  className,
  dualTone = true,
}: {
  className?: string;
  dualTone?: boolean;
}) {
  return (
    <span className={cn('brand-wordmark inline-flex items-baseline whitespace-nowrap font-semibold tracking-[0.04em]', className)}>
      {dualTone ? (
        <>
          <span style={{ color: 'var(--a, #E8A856)' }}>{SITE_NAME_PREFIX}</span>
          <span className="text-[#f3efe6]">{SITE_NAME_SUFFIX}</span>
        </>
      ) : (
        <span className="text-[#f3efe6]">{SITE_NAME}</span>
      )}
    </span>
  );
}
