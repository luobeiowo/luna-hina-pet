import { useEffect, useState } from 'react';
import { getStickerImageUrl } from '../lib/tauriBridge';
import type { PetResolution } from '../types/companion';

interface StickerImageProps {
  id: string;
  alt: string;
  size?: PetResolution;
  className?: string;
  draggable?: boolean;
}

/**
 * Loads a single PNG sticker from `240/` or `512/` with automatic fallback:
 * primary resolution -> alternate resolution -> clean missing-asset placeholder.
 * Never crashes even if the local sticker zip has not been extracted yet.
 */
export function StickerImage({
  id,
  alt,
  size = '240',
  className = '',
  draggable = false,
}: StickerImageProps) {
  const [attempt, setAttempt] = useState<'primary' | 'fallback' | 'missing'>('primary');

  useEffect(() => {
    setAttempt('primary');
  }, [id, size]);

  if (attempt === 'missing') {
    return (
      <div
        className={`sticker-missing ${className}`}
        title={`贴图 ${id}.png 缺失，请确认已解压至 assets/stickers/${size}/`}
      >
        <span className="sticker-missing-id">{id}</span>
        <span className="sticker-missing-label">{alt}</span>
      </div>
    );
  }

  const activeSize: PetResolution =
    attempt === 'primary' ? size : size === '512' ? '240' : '512';

  return (
    <img
      src={getStickerImageUrl(id, activeSize)}
      alt={alt}
      className={className}
      draggable={draggable}
      decoding="async"
      onError={() => {
        setAttempt((prev) => (prev === 'primary' ? 'fallback' : 'missing'));
      }}
    />
  );
}
