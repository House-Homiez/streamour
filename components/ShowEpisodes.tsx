'use client';

import { useState } from 'react';
import Discussion from './Discussion';
import DiscussionPanel from './DiscussionPanel';
import type { CommentViewer } from './CommentThread';
import SocialChip from './SocialChip';
import VideoList, { type VideoRow } from './VideoList';
import { seasonTargetKey, showTargetKey } from '@/lib/targets';
import { useShowSocial } from '@/lib/use-show-social';
import type { ShowSocial } from '@/lib/social';

/**
 * The interactive part of a show's page: ratings and comments for the show
 * and the season, and the season's episodes with their own.
 */
export default function ShowEpisodes({
  showName,
  seasonName,
  episodes,
  initialSocial,
  canParty,
  viewer,
  seasonNav,
}: {
  showName: string;
  seasonName: string;
  episodes: VideoRow[];
  initialSocial: ShowSocial;
  /** Whether the viewer may start watch parties. */
  canParty: boolean;
  viewer: CommentViewer;
  /** The season tabs (links rendered by the server), shown above the episodes. */
  seasonNav?: React.ReactNode;
}) {
  const { social, rate, setCommentCount } = useShowSocial(showName, initialSocial);
  const [discussion, setDiscussion] = useState<{ targetKey: string; title: string; subtitle?: string } | null>(null);
  const showKey = showTargetKey(showName);
  const seasonKey = seasonTargetKey(showName, seasonName);
  // What the comments column is about: the whole show, or this season.
  const [scope, setScope] = useState<'show' | 'season'>('show');
  const scopeKey = scope === 'show' ? showKey : seasonKey;

  return (
    <div className="mt-8 grid gap-x-10 gap-y-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
      <section aria-labelledby="episodes-heading" className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <h2 id="episodes-heading" className="text-xl font-bold">
            Episodes
          </h2>
          <span className="text-sm text-gray-400">
            {seasonName} · {episodes.length} episode{episodes.length === 1 ? '' : 's'}
          </span>
        </div>
        {seasonNav}

        <VideoList
          videos={episodes}
          canParty={canParty}
          lineFor={index => `Episode ${index + 1}`}
          extraFor={episode => (
            <SocialChip
              label={episode.name}
              rating={social.ratings[episode.episodeKey]}
              commentCount={social.commentCounts[episode.episodeKey] ?? 0}
              onOpen={() =>
                setDiscussion({
                  targetKey: episode.episodeKey,
                  title: episode.name,
                  subtitle: `${showName} · ${seasonName}`,
                })
              }
            />
          )}
        />
      </section>

      <section id="discussion" aria-labelledby="discussion-heading" className="min-w-0 scroll-mt-20">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 id="discussion-heading" className="text-xl font-bold">
            Ratings &amp; comments
          </h2>
          <div role="tablist" aria-label="What to rate and discuss" className="inline-flex p-1 rounded-full bg-gray-900 ring-1 ring-gray-800">
            {(
              [
                ['show', 'The show', showKey],
                ['season', seasonName, seasonKey],
              ] as const
            ).map(([value, label, key]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={scope === value}
                onClick={() => setScope(value)}
                className={`h-8 px-3.5 rounded-full text-sm font-medium whitespace-nowrap transition-colors ${
                  scope === value ? 'bg-gray-100 text-gray-950' : 'text-gray-300 hover:text-white'
                }`}
              >
                {label}
                {(social.commentCounts[key] ?? 0) > 0 && (
                  <span className={scope === value ? 'text-gray-600' : 'text-gray-500'}> · {social.commentCounts[key]}</span>
                )}
              </button>
            ))}
          </div>
        </div>
        <Discussion
          key={scopeKey}
          targetKey={scopeKey}
          rating={social.ratings[scopeKey]}
          onRate={score => rate(scopeKey, score)}
          onCommentCount={count => setCommentCount(scopeKey, count)}
          viewer={viewer}
        />
      </section>

      {discussion && (
        <DiscussionPanel
          title={discussion.title}
          subtitle={discussion.subtitle}
          targetKey={discussion.targetKey}
          rating={social.ratings[discussion.targetKey]}
          onRate={score => rate(discussion.targetKey, score)}
          onCommentCount={count => setCommentCount(discussion.targetKey, count)}
          onClose={() => setDiscussion(null)}
          viewer={viewer}
        />
      )}
    </div>
  );
}
