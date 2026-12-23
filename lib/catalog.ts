// The library as pages show it: each show with its poster, the viewer's
// friends on it, its rating, categories and whether it is on the viewer's
// list. One place builds this so Home, Browse and the show page agree.

import { showsWithPosters, type ShowWithPoster } from './posters';
import { episodeKeyFromVideoPath } from './episode-key';
import {
  categoriesByShow,
  friendBadges,
  popularity,
  recentShows,
  showRatings,
  watchlistNames,
  type FriendBadge,
} from './activity';
import { listRecentlyPlayed, type RecentlyPlayedItem } from './watch-state';
import { listPartiesFor } from './party';
import { factsAbout, TITLE_TYPES, typesAmong, videoPlace, type TitleType } from './title-types';

export interface ShowCard {
  id: string;
  name: string;
  type: TitleType;
  /** `/api/media/...` URL of the poster, or null. Resize with imageUrl(). */
  poster: string | null;
  seasonCount: number;
  episodeCount: number;
  friends: FriendBadge[];
  rating: { average: number; count: number } | null;
  categories: string[];
  inList: boolean;
  /** People who watched it in the last 30 days. */
  viewers: number;
  addedAt: number;
}

export interface Catalog {
  shows: ShowWithPoster[];
  cards: ShowCard[];
  byName: Map<string, ShowCard>;
}

export async function buildCatalog(viewerId: string): Promise<Catalog> {
  const shows = await showsWithPosters();
  const [badges, viewers, ratings, list, categories] = await Promise.all([
    friendBadges(viewerId),
    popularity(),
    showRatings(shows),
    watchlistNames(viewerId),
    categoriesByShow(),
  ]);
  const listed = new Set(list);
  const cards = shows.map<ShowCard>(show => ({
    id: show.id,
    name: show.name,
    type: show.type,
    poster: show.thumbnail,
    seasonCount: show.seasons.length,
    episodeCount: show.seasons.reduce((sum, season) => sum + season.episodes.length, 0),
    friends: badges.get(show.name) ?? [],
    rating: ratings.get(show.name) ?? null,
    categories: categories.get(show.name) ?? [],
    inList: listed.has(show.name),
    viewers: viewers.get(show.name) ?? 0,
    addedAt: show.addedAt,
  }));
  return { shows, cards, byName: new Map(cards.map(card => [card.name, card])) };
}

/** The player URL for an episode. */
export function watchUrl(videoPath: string, title: string): string {
  return `/watch?${new URLSearchParams({ video: videoPath, title }).toString()}`;
}

export interface ContinueItem extends RecentlyPlayedItem {
  /** Episode thumbnail, else the show's poster, else null. */
  image: string | null;
  href: string;
  episodeKey: string;
  type: TitleType;
  /** "Season 1 · 03 - Name", or empty for a movie. */
  place: string;
}

export interface RecentItem {
  card: ShowCard;
  /** "Season 1 · 03 - Name": the episode they were last on. Empty for a movie. */
  lastEpisode: string;
}

export interface HomeRow {
  id: string;
  title: string;
  /** Where "See all" goes, when there is more to see. */
  href?: string;
  cards: ShowCard[];
}

export interface HomeData {
  hero: ContinueItem | null;
  continueWatching: ContinueItem[];
  recent: RecentItem[];
  parties: Awaited<ReturnType<typeof listPartiesFor>>;
  rows: HomeRow[];
  /** Everything in the library, whatever the filter. */
  totalTitles: number;
  /** The types there are, to filter by. */
  types: TitleType[];
  /** The type the page is limited to, or null for everything. */
  type: TitleType | null;
}

function findEpisodeImage(show: ShowWithPoster, item: RecentlyPlayedItem): string | null {
  for (const season of show.seasons) {
    const episode = season.episodes.find(e => e.path === item.videoPath);
    if (episode) return episode.thumbnail ?? show.thumbnail;
  }
  return show.thumbnail;
}

const ROW_LIMIT = 18;

/** Everything the home page shows, for one viewer; only titles of one type when asked. */
export async function buildHome(viewerId: string, wantedType: TitleType | null = null): Promise<HomeData> {
  const [catalog, inProgress, recentRows, allParties] = await Promise.all([
    buildCatalog(viewerId),
    listRecentlyPlayed(viewerId),
    recentShows(viewerId),
    listPartiesFor(viewerId),
  ]);
  const types = typesAmong(catalog.cards);
  const type = wantedType && types.includes(wantedType) ? wantedType : null;
  const cards = type ? catalog.cards.filter(card => card.type === type) : catalog.cards;
  const byName = new Map(cards.map(card => [card.name, card]));
  const facts = new Map(catalog.shows.map(show => [show.name, factsAbout(show, show.type)]));
  const parties = type ? allParties.filter(party => byName.has(party.showName)) : allParties;

  // Only what still exists in the library.
  const continueItems = inProgress.flatMap<ContinueItem>(item => {
    const show = catalog.shows.find(candidate => candidate.id === item.showId);
    const card = show && byName.get(show.name);
    if (!card || !show.seasons.some(season => season.episodes.some(episode => episode.path === item.videoPath))) return [];
    const place = videoPlace(facts.get(card.name), item.seasonName, item.episodeName);
    return [
      {
        ...item,
        type: card.type,
        place,
        image: findEpisodeImage(show, item),
        href: watchUrl(item.videoPath, place ? `${item.showName} · ${place}` : item.showName),
        episodeKey: episodeKeyFromVideoPath(item.videoPath) ?? '',
      },
    ];
  });

  const inProgressShows = new Set(continueItems.map(item => item.showName));
  const recent: RecentItem[] = [];
  for (const row of recentRows) {
    const card = byName.get(row.showName);
    if (!card || inProgressShows.has(row.showName)) continue;
    const [, seasonName = '', fileName = ''] = row.episodeKey.split('/');
    recent.push({ card, lastEpisode: videoPlace(facts.get(card.name), seasonName, fileName.replace(/\.(mkv|mp4)$/i, '')) });
  }

  const browse = (params: Record<string, string>) => {
    const query = new URLSearchParams({ ...(type ? { type } : {}), ...params }).toString();
    return query ? `/browse?${query}` : '/browse';
  };
  const rows: HomeRow[] = [];
  const add = (id: string, title: string, list: ShowCard[], href?: string) => {
    if (list.length > 0) rows.push({ id, title, href, cards: list.slice(0, ROW_LIMIT) });
  };

  add('list', 'My list', cards.filter(card => card.inList), '/list');
  add(
    'friends',
    'Popular with friends',
    cards.filter(card => card.friends.length > 0).sort((a, b) => b.friends.length - a.friends.length || b.viewers - a.viewers)
  );
  // A ranking of one show is not a ranking.
  const popular = cards.filter(card => card.viewers > 0);
  if (popular.length >= 2) {
    add('popular', 'Popular on Streamour', popular.sort((a, b) => b.viewers - a.viewers || a.name.localeCompare(b.name)));
  }
  // These two only say something once there is enough to rank or to be new among.
  const rated = cards.filter(card => card.rating);
  if (rated.length >= 3) {
    add(
      'top-rated',
      'Top rated',
      rated.sort((a, b) => b.rating!.average - a.rating!.average || b.rating!.count - a.rating!.count)
    );
  }
  if (cards.length > 12) {
    add('new', 'Recently added', [...cards].sort((a, b) => b.addedAt - a.addedAt).slice(0, 12));
  }

  const categories = [...new Set(cards.flatMap(card => card.categories))].sort((a, b) => a.localeCompare(b));
  for (const category of categories) {
    add(
      `category-${category}`,
      category,
      cards.filter(card => card.categories.includes(category)),
      browse({ category })
    );
  }
  const only = type ?? (types.length === 1 ? types[0] : null);
  add('all', only ? `All ${TITLE_TYPES[only].noun}s` : 'Everything', cards, browse({}));

  return {
    hero: continueItems[0] ?? null,
    continueWatching: continueItems.slice(1),
    recent,
    parties,
    rows,
    totalTitles: catalog.cards.length,
    types,
    type,
  };
}
