import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import CreatorProfilePage from '@/app/[username]/page';
import { fetchCreatorSummary } from '@/app/[username]/creator-summary';

vi.mock('@/app/[username]/creator-summary', () => ({
  fetchCreatorSummary: vi.fn(),
}));

vi.mock('@/app/[username]/CreatorProfileClient', () => ({
  default: ({ initialCreator }: { initialCreator?: { username?: string } }) => (
    <div
      data-testid="creator-profile-client"
      data-initial-creator={initialCreator?.username ?? ''}
    />
  ),
}));

const mockFetchCreatorSummary = vi.mocked(fetchCreatorSummary);

function getJsonLd(container: HTMLElement) {
  const script = container.querySelector('script[type="application/ld+json"]');
  return script ? JSON.parse(script.innerHTML) : null;
}

describe('CreatorProfilePage JSON-LD', () => {
  beforeEach(() => {
    mockFetchCreatorSummary.mockReset();
  });

  it('emits a ProfilePage/Person JSON-LD block with name, image, and description', async () => {
    mockFetchCreatorSummary.mockResolvedValue({
      status: 'found',
      creator: {
        username: 'awesome_dev',
        displayName: 'Awesome Dev',
        bio: 'Building cool things on Stellar.',
        avatarUrl: 'https://cdn.example.com/avatar.png',
        donationGoal: null,
        updatedAt: '2026-05-01T12:00:00.000Z',
      },
    });

    const page = await CreatorProfilePage({ params: Promise.resolve({ username: 'awesome_dev' }) });
    const { container } = render(page);

    const jsonLd = getJsonLd(container);
    expect(jsonLd).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'ProfilePage',
      mainEntity: {
        '@type': 'Person',
        name: 'Awesome Dev',
        description: 'Building cool things on Stellar.',
        image: 'https://cdn.example.com/avatar.png',
      },
    });
    expect(jsonLd.mainEntity.url).toContain('/awesome_dev');
    expect(jsonLd.dateModified).toBe('2026-05-01T12:00:00.000Z');
  });

  it('falls back to username and a default description when displayName/bio are missing', async () => {
    mockFetchCreatorSummary.mockResolvedValue({
      status: 'found',
      creator: {
        username: 'plain_creator',
        displayName: null,
        bio: null,
        avatarUrl: null,
        donationGoal: null,
        updatedAt: '2026-05-01T12:00:00.000Z',
      },
    });

    const page = await CreatorProfilePage({ params: Promise.resolve({ username: 'plain_creator' }) });
    const { container } = render(page);

    const jsonLd = getJsonLd(container);
    expect(jsonLd.mainEntity.name).toBe('plain_creator');
    expect(jsonLd.mainEntity.description).toContain('plain_creator');
    expect(jsonLd.mainEntity.image).toBeUndefined();
  });

  it('renders the client fallback without JSON-LD when the lookup is unavailable', async () => {
    mockFetchCreatorSummary.mockResolvedValue({ status: 'unavailable', creator: null });

    const page = await CreatorProfilePage({ params: Promise.resolve({ username: 'temporarily_unavailable' }) });
    const { container } = render(page);

    expect(container.querySelector('script[type="application/ld+json"]')).toBeNull();
    expect(container.querySelector('[data-testid="creator-profile-client"]')).toBeInTheDocument();
  });
});

describe('CreatorProfilePage static rendering (#700/#701)', () => {
  beforeEach(() => {
    mockFetchCreatorSummary.mockReset();
  });

  it('passes the server-fetched creator to the client so the profile can render immediately', async () => {
    mockFetchCreatorSummary.mockResolvedValue({
      status: 'found',
      creator: {
        username: 'alice',
        displayName: 'Alice',
        bio: 'Stellar creator',
        avatarUrl: null,
        donationGoal: null,
        updatedAt: '2026-05-01T12:00:00.000Z',
      },
    });

    const page = await CreatorProfilePage({ params: Promise.resolve({ username: 'alice' }) });
    const { container } = render(page);

    expect(container.querySelector('[data-testid="creator-profile-client"]')).toHaveAttribute(
      'data-initial-creator',
      'alice',
    );
  });

  it('does not render an inline documentElement.lang patch script', async () => {
    mockFetchCreatorSummary.mockResolvedValue({
      status: 'found',
      creator: {
        username: 'alice',
        displayName: 'Alice',
        bio: null,
        avatarUrl: null,
        donationGoal: null,
        updatedAt: '2026-05-01T12:00:00.000Z',
      },
    });

    const page = await CreatorProfilePage({ params: Promise.resolve({ username: 'alice' }) });
    const { container } = render(page);

    const langPatch = Array.from(container.querySelectorAll('script:not([type])')).find((s) =>
      s.innerHTML.includes('documentElement.lang'),
    );
    expect(langPatch).toBeUndefined();
  });
});
