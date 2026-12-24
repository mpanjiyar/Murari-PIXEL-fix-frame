/**
 * Official TechVanta logo component.
 * - When no custom `src` is provided, renders the uploaded pixel chevron asset
 *   (`/assets/aistudio/Red_Pixel_Chevron_Logo_a952c197.png`) framed in an aspect-matched
 *   container (`173/100`) so its visual height aligns cleanly beside the Pixel Frame logo.
 * - In `theme` colorMode (default), uses CSS mask-image + `bg-current` so the mark
 *   dynamically adapts to the active theme and brand accent color (matching PFLogo).
 * - In `original` colorMode, preserves the image's original colors.
 * - When a custom `src` is uploaded or provided by an admin, renders cleanly with `object-contain`
 *   (or tinted via CSS mask when `colorMode === 'theme'`).
 */

export const TECHVANTA_LOGO_SRC = '/assets/aistudio/Red_Pixel_Chevron_Logo_a952c197.png';

export type TechVantaLogoColorMode = 'theme' | 'original';

interface TechVantaLogoProps {
  src?: string;
  colorMode?: TechVantaLogoColorMode;
  className?: string;
  title?: string;
  alt?: string;
  onError?: () => void;
}

export default function TechVantaLogo({
  src = '',
  colorMode = 'theme',
  className = '',
  title = 'TechVanta',
  alt = 'TechVanta official logo',
  onError,
}: TechVantaLogoProps) {
  const trimmedSrc = src.trim();
  const isCustom = Boolean(trimmedSrc);
  const useThemeMask = colorMode === 'theme';

  // Custom logo rendering (uploaded or external URL)
  if (isCustom) {
    if (useThemeMask) {
      const safeUrl = trimmedSrc.replace(/"/g, '%22').replace(/'/g, '%27');
      return (
        <span
          role="img"
          aria-label={alt}
          title={title}
          className={`relative inline-flex items-center justify-center shrink-0 aspect-square select-none transition-all duration-300 ${
            className || 'h-[22px] sm:h-[26px] md:h-[29px]'
          }`}
        >
          <span
            aria-hidden="true"
            className="block w-full h-full bg-current transition-colors duration-300"
            style={{
              maskImage: `url("${safeUrl}")`,
              WebkitMaskImage: `url("${safeUrl}")`,
              maskSize: 'contain',
              WebkitMaskSize: 'contain',
              maskPosition: 'center',
              WebkitMaskPosition: 'center',
              maskRepeat: 'no-repeat',
              WebkitMaskRepeat: 'no-repeat',
            }}
          />
          {/* Hidden image strictly to surface broken URL errors cleanly */}
          <img
            src={trimmedSrc}
            alt=""
            aria-hidden="true"
            onError={onError}
            referrerPolicy="no-referrer"
            className="sr-only"
          />
        </span>
      );
    }

    return (
      <span
        className={`relative inline-flex items-center justify-center shrink-0 select-none transition-all duration-300 ${
          className || 'h-[22px] sm:h-[26px] md:h-[29px]'
        }`}
        title={title}
      >
        <img
          src={trimmedSrc}
          alt={alt}
          draggable={false}
          onError={onError}
          referrerPolicy="no-referrer"
          className="h-full w-auto max-w-[140px] object-contain rounded-sm pointer-events-none select-none"
        />
      </span>
    );
  }

  // Default official TechVanta pixel chevron mark
  return (
    <span
      role="img"
      aria-label={alt}
      title={title}
      className={`relative inline-flex items-center justify-center shrink-0 overflow-hidden aspect-[173/100] select-none transition-all duration-300 ${
        className || 'h-[22px] sm:h-[26px] md:h-[29px]'
      }`}
    >
      {useThemeMask ? (
        <span
          aria-hidden="true"
          className="block w-full h-full bg-current transition-colors duration-300 [mask-image:url('/assets/aistudio/Red_Pixel_Chevron_Logo_a952c197.png')] [-webkit-mask-image:url('/assets/aistudio/Red_Pixel_Chevron_Logo_a952c197.png')] [mask-size:auto_168%] [-webkit-mask-size:auto_168%] [mask-position:center] [-webkit-mask-position:center] [mask-repeat:no-repeat] [-webkit-mask-repeat:no-repeat]"
        />
      ) : (
        <img
          src={TECHVANTA_LOGO_SRC}
          alt={alt}
          draggable={false}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-[168%] w-auto max-w-none pointer-events-none select-none"
        />
      )}
    </span>
  );
}
