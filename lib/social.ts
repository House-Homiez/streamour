// Ratings and comments on shows, seasons and episodes.
//
// Visibility: every signed-in member sees every rating and comment (the site
// is invite-only). Friends are called out by name next to the averages.
//
// A title without seasons (a movie) is rated and discussed as a whole, under its own key.
// What people left on its "season" or file, before the site knew it was a movie, is read
// together with that and never rewritten, so it is all still there if it becomes a show.

import fs from 'fs/promises';
import { db } from './db';
import { friendIds } from './friends';
import { resolveMediaPath } from './media-path';
import { publicUserSelect, toPublicUser, type PublicUser } from './profile';
import { averageScore, parseTargetKey, type TargetInfo } from './targets';
import { oneScoreEach, TITLE_TYPES } from './title-types';
import { factsOf } from './titles';

/** The target, if the key is well-formed and the thing exists in the library. */
export async function existingTarget(targetKey: unknown): Promise<TargetInfo | null> {
  const info = parseTargetKey(targetKey);
  if (!info) return null;
  const path = resolveMediaPath(info.targetKey.split('/').map(encodeURIComponent));
  if (!path) return null;
  try {
    const stat = await fs.stat(path);
    return (info.type === 'episode' ? stat.isFile() : stat.isDirectory()) ? info : null;
  } catch {
    return null;
  }
}

/** Whether everything in this title counts as being about the title itself. */
async function isOneThing(showName: string): Promise<boolean> {
  const facts = await factsOf(showName);
  return facts !== undefined && !TITLE_TYPES[facts.type].hasSeasons;
}

/** Rows about a title and everything inside it. */
const within = (showName: string) => ({
  OR: [{ targetKey: showName }, { targetKey: { startsWith: `${showName}/` } }],
});

export interface RatingSummary {
  average: number | null;
  count: number;
  mine: number | null;
  /** What the viewer's friends gave it. */
  friends: { user: PublicUser; score: number }[];
}

export interface ShowSocial {
  ratings: Record<string, RatingSummary>;
  commentCounts: Record<string, number>;
}

/** Ratings and comment counts for a show and everything inside it, in two queries. */
export async function showSocial(viewerId: string, showName: string): Promise<ShowSocial> {
  const where = within(showName);
  const [allRatings, comments, friends, whole] = await Promise.all([
    db.rating.findMany({ where, include: { user: { select: publicUserSelect } } }),
    db.comment.groupBy({ by: ['targetKey'], where: { ...where, deletedAt: null }, _count: { _all: true } }),
    friendIds(viewerId),
    isOneThing(showName),
  ]);
  const ratings = whole ? oneScoreEach(allRatings) : allRatings;
  const friendSet = new Set(friends);

  const byTarget = new Map<string, typeof ratings>();
  for (const rating of ratings) {
    const key = whole ? showName : rating.targetKey;
    const list = byTarget.get(key) ?? [];
    list.push(rating);
    byTarget.set(key, list);
  }

  const result: ShowSocial = { ratings: {}, commentCounts: {} };
  for (const [targetKey, list] of byTarget) {
    result.ratings[targetKey] = {
      average: averageScore(list.map(r => r.score)),
      count: list.length,
      mine: list.find(r => r.userId === viewerId)?.score ?? null,
      friends: list
        .filter(r => friendSet.has(r.userId))
        .map(r => ({ user: toPublicUser(r.user), score: r.score }))
        .sort((a, b) => b.score - a.score),
    };
  }
  for (const row of comments) {
    const key = whole ? showName : row.targetKey;
    result.commentCounts[key] = (result.commentCounts[key] ?? 0) + row._count._all;
  }
  return result;
}

export async function setRating(userId: string, target: TargetInfo, score: number | null): Promise<void> {
  const whole = await isOneThing(target.showName);
  const targetKey = whole ? target.showName : target.targetKey;
  if (score === null) {
    // Taking back a movie's rating takes back all of it, or an older one would reappear.
    await db.rating.deleteMany({ where: { userId, ...(whole ? within(target.showName) : { targetKey }) } });
    return;
  }
  await db.rating.upsert({
    where: { userId_targetKey: { userId, targetKey } },
    update: { score, updatedAt: new Date() },
    create: { userId, targetKey, score },
  });
}

export interface CommentView {
  id: string;
  user: PublicUser;
  body: string;
  createdAt: string;
  edited: boolean;
  /** The viewer may edit it (their own). */
  canEdit: boolean;
  /** The viewer may delete it (their own, or they are an owner). */
  canDelete: boolean;
}

export async function listComments(
  viewer: { id: string; role: string },
  target: TargetInfo
): Promise<CommentView[]> {
  const whole = await isOneThing(target.showName);
  const rows = await db.comment.findMany({
    where: { ...(whole ? within(target.showName) : { targetKey: target.targetKey }), deletedAt: null },
    orderBy: { createdAt: 'desc' },
    take: 500,
    include: { user: { select: publicUserSelect } },
  });
  return rows.map(row => ({
    id: row.id,
    user: toPublicUser(row.user),
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    edited: row.editedAt !== null,
    canEdit: row.userId === viewer.id,
    canDelete: row.userId === viewer.id || viewer.role === 'OWNER',
  }));
}

export async function addComment(userId: string, target: TargetInfo, body: string): Promise<void> {
  const targetKey = (await isOneThing(target.showName)) ? target.showName : target.targetKey;
  await db.comment.create({ data: { userId, targetKey, body } });
}
