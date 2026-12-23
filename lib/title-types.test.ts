import { describe, expect, it } from 'vitest';
import { guessRelease } from './bulk-upload-rules';
import { factsAbout, guessTitleType, isTitleType, mainVideo, oneScoreEach, sizeLabel, typesAmong, videoPlace } from './title-types';

const title = (name: string, seasons: Record<string, string[]>) => ({
  name,
  seasons: Object.entries(seasons).map(([season, videos]) => ({ name: season, episodes: videos.map(video => ({ name: video })) })),
});

describe('guessTitleType', () => {
  it('takes a single video for a movie', () => {
    expect(guessTitleType(title('Knives Out 2019', { 'Season 1': ['Knives Out 2019'] }))).toBe('movie');
    expect(guessTitleType(title('Knives Out', { 'Season 1': ['Knives.Out.2019.1080p.x264'] }))).toBe('movie');
    // Named after the title, so it is the title, whatever that looks like.
    expect(guessTitleType(title('300', { 'Season 1': ['300'] }))).toBe('movie');
    expect(guessTitleType(title('Mr. Nobody', { 'Season 1': ['Mr. Nobody'] }))).toBe('movie');
  });

  it('takes an episode for a show, even the only one', () => {
    for (const name of ['01 - Pilot', 'Show.S01E01.1080p', 'Show 1x01', 'Episode 1', 'E01', '01']) {
      expect(guessTitleType(title('Show', { 'Season 1': [name] })), name).toBe('tv');
    }
    expect(guessTitleType(title('Show', { 'Season 2': ['The Return'] }))).toBe('tv');
  });

  it('takes several videos for a show', () => {
    expect(guessTitleType(title('Show', { 'Season 1': ['A', 'B'] }))).toBe('tv');
    expect(guessTitleType(title('Show', { 'Season 1': ['A'], 'Season 2': ['B'] }))).toBe('tv');
  });
});

describe('guessRelease', () => {
  it('tells movies from episodes, seasons and whole shows', () => {
    expect(guessRelease('Knives.Out.2019.1080p.BluRay.x264-GRP')).toEqual({ kind: 'movie', title: 'Knives Out (2019)', season: '1' });
    expect(guessRelease('Space.Cats.S02.1080p.WEB-DL')).toEqual({ kind: 'tv', title: 'Space Cats', season: '2' });
    expect(guessRelease('Space Cats S02E03 720p')).toEqual({ kind: 'tv', title: 'Space Cats', season: '2' });
    expect(guessRelease('Space Cats Season 3 Complete')).toEqual({ kind: 'tv', title: 'Space Cats', season: '3' });
    expect(guessRelease('Space Cats Complete Series 1080p').kind).toBe('tv');
  });

  it("uses the library's own spelling", () => {
    expect(guessRelease('space.cats.s02.1080p', ['Space Cats']).title).toBe('Space Cats');
  });
});

describe('mainVideo', () => {
  const pick = (name: string, ...videos: string[]) => mainVideo(name, videos.map(video => ({ name: video })))?.name;
  it('is the one named after the title, else the first', () => {
    expect(pick('Dune', 'Behind the scenes', 'Dune')).toBe('Dune');
    expect(pick('Dune', 'Behind the scenes', 'Dune 2021 1080p')).toBe('Dune 2021 1080p');
    expect(pick('Dune', 'Dunes of Mars', 'Part 1')).toBe('Dunes of Mars');
    expect(pick('Dune')).toBeUndefined();
  });
});

describe('labels', () => {
  it('leaves seasons and episodes out for a movie', () => {
    const show = factsAbout(title('Show', { 'Season 1': ['01 - Pilot'] }), 'tv');
    const film = factsAbout(title('Dune', { 'Season 1': ['dune.2021'] }), 'movie');
    const extended = factsAbout(title('Dune', { 'Season 1': ['Bloopers', 'Dune'] }), 'movie');
    expect(videoPlace(show, 'Season 1', '01 - Pilot')).toBe('Season 1 · 01 - Pilot');
    expect(videoPlace(undefined, 'Season 1', '01 - Pilot')).toBe('Season 1 · 01 - Pilot');
    expect(videoPlace(film, 'Season 1', 'dune.2021')).toBe('');
    expect(videoPlace(extended, 'Season 1', 'Dune')).toBe('');
    expect(videoPlace(extended, 'Season 1', 'Bloopers')).toBe('Bloopers');
    expect([sizeLabel('movie', 1), sizeLabel('tv', 1), sizeLabel('tv', 3)]).toEqual(['Movie', '1 season', '3 seasons']);
  });

  it('knows its types', () => {
    expect(typesAmong([{ type: 'tv' }, { type: 'movie' }, { type: 'tv' }])).toEqual(['movie', 'tv']);
    expect(['movie', 'tv', 'toString', '', null, undefined].map(isTitleType)).toEqual([true, true, false, false, false, false]);
  });
});

describe('oneScoreEach', () => {
  const row = (userId: string, targetKey: string, score: number, day = 1) => ({ userId, targetKey, score, updatedAt: new Date(2026, 0, day) });
  it("counts a person once: the title's score, else the file's, else the season's", () => {
    const scores = oneScoreEach([
      row('a', 'Dune/Season 1/Dune.mkv', 5, 9),
      row('a', 'Dune', 8),
      row('b', 'Dune/Season 1', 3, 9),
      row('b', 'Dune/Season 1/Dune.mkv', 6),
      row('c', 'Dune/Season 1', 4),
      row('d', 'Dune/Season 1/Old.mkv', 1, 2),
      row('d', 'Dune/Season 1/New.mkv', 9, 3),
    ]);
    expect(Object.fromEntries(scores.map(({ userId, score }) => [userId, score]))).toEqual({ a: 8, b: 6, c: 4, d: 9 });
  });
});
