'use client';

import type { CommentViewer } from './CommentThread';
import Discussion from './Discussion';
import VideoList, { type VideoRow } from './VideoList';
import type { ShowSocial } from '@/lib/social';
import { showTargetKey } from '@/lib/targets';
import { useShowSocial } from '@/lib/use-show-social';

/**
 * The lower part of the page of a title without seasons: any videos besides the main one,
 * and one place for ratings and comments.
 */
export default function MovieDetails({
  showName,
  others,
  initialSocial,
  canParty,
  viewer,
}: {
  showName: string;
  /** A second part, bonus features. */
  others: VideoRow[];
  initialSocial: ShowSocial;
  canParty: boolean;
  viewer: CommentViewer;
}) {
  const { social, rate, setCommentCount } = useShowSocial(showName, initialSocial);
  const key = showTargetKey(showName);
  return (
    <div
      className={`mt-8 grid gap-x-10 gap-y-10 ${
        others.length > 0 ? 'xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]' : 'max-w-3xl'
      }`}
    >
      {others.length > 0 && (
        <section aria-labelledby="videos-heading" className="min-w-0">
          <h2 id="videos-heading" className="text-xl font-bold">
            More videos
          </h2>
          <VideoList videos={others} canParty={canParty} />
        </section>
      )}
      <section id="discussion" aria-labelledby="discussion-heading" className="min-w-0 scroll-mt-20">
        <h2 id="discussion-heading" className="text-xl font-bold mb-4">
          Ratings &amp; comments
        </h2>
        <Discussion
          targetKey={key}
          rating={social.ratings[key]}
          onRate={score => rate(key, score)}
          onCommentCount={count => setCommentCount(key, count)}
          viewer={viewer}
        />
      </section>
    </div>
  );
}
