import { useState } from 'react';
import type { VaultCategory } from '../types/api.types';

interface AppFaviconProps {
  name: string;
  url: string;
  category: VaultCategory;
  size?: 'sm' | 'md' | 'lg';
}

function extractDomain(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || parsed.hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(parsed.hostname)) {
      return null;
    }
    return parsed.hostname;
  } catch {
    return null;
  }
}

export function getAppInitials(name: string): string {
  const clean = (name || '').replace(/[()[\]]/g, ' ').trim();
  if (!clean) return 'AP';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function getCategoryTone(category: VaultCategory): string {
  switch (category) {
    case 'dev':
      return 'pm-avatar--dev';
    case 'erp_saas':
      return 'pm-avatar--erp';
    case 'infra':
      return 'pm-avatar--infra';
    case 'finance':
      return 'pm-avatar--finance';
    case 'social':
      return 'pm-avatar--social';
    case 'email':
      return 'pm-avatar--email';
    default:
      return 'pm-avatar--other';
  }
}

export function AppFavicon({ name, url, category, size = 'md' }: AppFaviconProps) {
  const domain = extractDomain(url);
  const [imgFailed, setImgFailed] = useState(false);

  const sizeClass = size === 'lg' ? 'pm-avatar--lg' : size === 'sm' ? 'pm-avatar--sm' : '';
  const toneClass = getCategoryTone(category);

  if (domain && !imgFailed) {
    return (
      <span className={`pm-avatar pm-avatar--favicon ${sizeClass}`} aria-hidden="true">
        <img
          src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`}
          alt=""
          width={size === 'lg' ? 24 : 20}
          height={size === 'lg' ? 24 : 20}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
        />
      </span>
    );
  }

  return (
    <span className={`pm-avatar ${toneClass} ${sizeClass}`} aria-hidden="true">
      {getAppInitials(name)}
    </span>
  );
}
