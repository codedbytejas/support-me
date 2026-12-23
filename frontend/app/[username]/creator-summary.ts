import { apiFetch } from '@/lib/api';
import type { ProfileTheme } from '@/lib/theme';

export interface CreatorSummary {
  id?: number;
  username: string;
  walletAddress?: string | null;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  socialLinks?: Record<string, string> | null;
  acceptsXlm?: boolean;
  acceptsUsdc?: boolean;
  acceptsUsdt?: boolean;
  donationGoal: number | null;
  presetAmounts?: number[] | null;
  theme?: ProfileTheme | null;
  createdAt?: string;
  // ISO timestamp of the last profile change; used for JSON-LD dateModified
  // so crawlers see a stable value instead of the render time (#459).
  updatedAt: string;
}

type CreatorSummaryResult =
  | { status: 'found'; creator: CreatorSummary }
  | { status: 'not-found' | 'unavailable'; creator: null };

// Server-side lookup for the page, metadata, preview images and the client's
// initial profile data (#701). Next dedupes/caches this fetch across metadata
// and image routes; the client only refetches for retry/SSE updates.
export async function fetchCreatorSummary(username: string): Promise<CreatorSummaryResult> {
  try {
    const res = await apiFetch(`/api/creators/${encodeURIComponent(username)}`, {
      next: { revalidate: 60 },
    });
    if (res.status === 404) return { status: 'not-found', creator: null };
    if (!res.ok) return { status: 'unavailable', creator: null };
    const creator: CreatorSummary = await res.json();
    return { status: 'found', creator };
  } catch {
    return { status: 'unavailable', creator: null };
  }
}
