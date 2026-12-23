// The numbers and recent activity on the owner's Admin page.

import { db } from './db';
import { publicUserSelect, toPublicUser } from './profile';
import { describeTarget } from './profile-data';
import { TITLE_TYPES, typesAmong } from './title-types';
import { titleFacts } from './titles';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export async function adminOverview() {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - WEEK_MS);
  const [
    titles,
    members,
    disabled,
    activeSessions,
    openInvites,
    openParties,
    ratings,
    comments,
    downloads,
    newest,
    recentComments,
  ] = await Promise.all([
    titleFacts(),
    db.user.count({ where: { disabledAt: null } }),
    db.user.count({ where: { disabledAt: { not: null } } }),
    db.session.findMany({
      where: { lastSeenAt: { gte: weekAgo }, expiresAt: { gt: now } },
      select: { userId: true },
      distinct: ['userId'],
    }),
    db.invite.findMany({ where: { revokedAt: null, expiresAt: { gt: now } }, select: { useCount: true, maxUses: true } }),
    db.party.count({ where: { closedAt: null } }),
    db.rating.count(),
    db.comment.count({ where: { deletedAt: null } }),
    db.download.count(),
    db.user.findMany({
      where: { disabledAt: null },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { ...publicUserSelect, createdAt: true, role: true },
    }),
    db.comment.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 6,
      include: { user: { select: publicUserSelect } },
    }),
  ]);

  const library = [...titles.values()].filter(title => title.videoCount > 0);
  const shows = library.filter(title => TITLE_TYPES[title.type].hasSeasons);
  return {
    titles: library.length,
    byType: typesAmong(library).map(type => ({ type, count: library.filter(title => title.type === type).length })),
    episodes: shows.reduce((sum, show) => sum + show.videoCount, 0),
    members,
    disabled,
    activeThisWeek: activeSessions.length,
    openInvites: openInvites.filter(invite => invite.useCount < invite.maxUses).length,
    openParties,
    ratings,
    comments,
    downloads,
    newest: newest.map(user => ({ user: toPublicUser(user), joinedAt: user.createdAt, role: user.role })),
    recentComments: recentComments.flatMap(comment => {
      const target = describeTarget(comment.targetKey, titles);
      return target
        ? [{ id: comment.id, user: toPublicUser(comment.user), body: comment.body, createdAt: comment.createdAt, label: target.label, showId: target.showId }]
        : [];
    }),
  };
}
