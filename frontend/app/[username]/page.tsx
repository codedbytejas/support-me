import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import CreatorProfileClient from './CreatorProfileClient';
import { fetchCreatorSummary, type CreatorSummary } from './creator-summary';
import { profileUrl } from '@/lib/siteUrl';

type ParamsPromise = Promise<{ username: string }>;

// The profile route is statically generated/ISR (#700): no request-time APIs
// (cookies, headers, searchParams) are read here, and a fresh profile is
// regenerated at most every 60s while locale is restored on the client.
export const dynamic = 'force-static';
export const revalidate = 60;

export async function generateMetadata({ params }: { params: ParamsPromise }): Promise<Metadata> {
  const { username } = await params;
  const { creator, status } = await fetchCreatorSummary(username);

  if (!creator) {
    return {
      title: status === 'not-found' ? 'Creator not found' : 'Creator profile',
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const name = creator.displayName || creator.username;
  const description = creator.bio?.trim() || `Support ${name} with a tip on SupportMe.`;
  const title = `Support ${name} (@${creator.username})`;

  // og:image / twitter:image come from the generated opengraph-image.tsx and
  // twitter-image.tsx next to this file (a 1200x630 card with the avatar).
  return {
    title,
    description,
    alternates: {
      // Canonicalise to the stored casing so /Alice and /alice do not look
      // like two different profiles when the API resolves usernames
      // case-insensitively (#459).
      canonical: `/${creator.username}`,
    },
    robots: {
      index: true,
      follow: true,
    },
    openGraph: {
      title,
      description,
      type: 'profile',
      siteName: 'SupportMe',
      url: `/${creator.username}`,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  };
}

export default async function CreatorProfilePage({ params }: { params: ParamsPromise }) {
  const { username } = await params;
  const { creator, status } = await fetchCreatorSummary(username);
  if (status === 'not-found') notFound();

  return (
    <>
      {creator && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(buildCreatorJsonLd(creator)) }}
        />
      )}
      <CreatorProfileClient params={params} initialCreator={creator ?? undefined} />
    </>
  );
}

function buildCreatorJsonLd(creator: CreatorSummary) {
  const name = creator.displayName || creator.username;
  const description = creator.bio?.trim() || `Support ${name} with a tip on SupportMe.`;
  const url = profileUrl(creator.username);

  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    dateModified: creator.updatedAt,
    mainEntity: {
      '@type': 'Person',
      name,
      description,
      url,
      ...(creator.avatarUrl ? { image: creator.avatarUrl } : {}),
    },
  };
}
