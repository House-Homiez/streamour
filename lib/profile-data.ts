// What a profile page shows about one person: numbers, ratings, comments.

import type { User } from '@prisma/client';
import { db } from './db';
import { friendIds } from './friends';
import { toPublicUser } from './profile';
import { parseTargetKey, type TargetInfo } from './targets';
import { oneScoreEach, TITLE_TYPES, type TitleFacts } from './title-types';
import { titleFacts } from './titles';

const RATINGS_SHOWN = 60;

export interface DescribedTarget {
  targetKey: string;
  /** "Movie", "TV show", "Season" or "Episode". */
  kind: string;
  label: string;
  showId: string;
  showName: string;
}

const KIND: Record<Exclude<TargetInfo['type'], 'show'>, string> = { season: 'Season', episode: 'Episode' };

/** What a rating or comment is about, in words. Everything about a movie is about the movie. */
export function describeTarget(targetKey: string, titles: ReadonlyMap<string, TitleFacts>): DescribedTarget | null {
  const info = parseTargetKey(targetKey);
  if (!info) return null;
  const { showId, showName } = info;
  const type = TITLE_TYPES[titles.get(showName)?.type ?? 'tv'];
  if (info.type === 'show' || !type.hasSeasons) {
    return { targetKey: showName, kind: type.label, label: showName, showId, showName };
  }
  return { targetKey, kind: KIND[info.type], label: info.label, showId, showName };
}

/** Only public facts: safe to send to any member. */
export async function profileOf(user: User) {
  const [friends, allRatings, comments, commentCount, titles] = await Promise.all([
    friendIds(user.id),
    db.rating.findMany({ where: { userId: user.id }, orderBy: { updatedAt: 'desc' } }),
    db.comment.findMany({
      where: { userId: user.id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 20,
    }),
    db.comment.count({ where: { userId: user.id, deletedAt: null } }),
    titleFacts(),
  ]);
  // One per thing rated: a movie may have an older rating on its file too.
  const byTarget = Map.groupBy(allRatings, rating => describeTarget(rating.targetKey, titles)?.targetKey);
  byTarget.delete(undefined);
  const ratings = [...byTarget.values()].flatMap(rows => oneScoreEach(rows));
  return {
    user: toPublicUser(user),
    joinedAt: user.createdAt,
    friendCount: friends.length,
    ratingCount: ratings.length,
    commentCount,
    ratings: ratings.slice(0, RATINGS_SHOWN).flatMap(rating => {
      const target = describeTarget(rating.targetKey, titles);
      return target ? [{ target, score: rating.score, updatedAt: rating.updatedAt }] : [];
    }),
    comments: comments.flatMap(comment => {
      const target = describeTarget(comment.targetKey, titles);
      return target ? [{ id: comment.id, target, body: comment.body, createdAt: comment.createdAt }] : [];
    }),
  };
}
