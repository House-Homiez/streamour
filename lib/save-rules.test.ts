import { describe, expect, it } from 'vitest';
import { attachment, episodeFileName, parseRange, saveSeasonsUrl, zipFileName } from './save-rules';

describe('names of saved files', () => {
  it('puts the show and season in front of an episode, but leaves a film alone', () => {
    expect(episodeFileName('Show', 'Season 1', '01 - Pilot.mkv', false)).toBe('Show - Season 1 - 01 - Pilot.mkv');
    expect(episodeFileName('Film 2019', 'Season 1', 'Film 2019.mp4', true)).toBe('Film 2019.mp4');
    // A movie with more than one video has no season to mention.
    expect(episodeFileName('Film 2019', null, 'Film 2019.mp4', false)).toBe('Film 2019.mp4');
    expect(episodeFileName('Film 2019', null, 'Bloopers.mp4', false)).toBe('Film 2019 - Bloopers.mp4');
  });

  it('says which seasons a ZIP holds', () => {
    expect(zipFileName('Show', ['Season 1', 'Season 2'], true)).toBe('Show.zip');
    expect(zipFileName('Show', ['Season 2'], false)).toBe('Show - Season 2.zip');
    expect(zipFileName('Show', ['Season 1', 'Season 3'], false)).toBe('Show - Seasons 1, 3.zip');
  });

  it('keeps quotes, accents and line breaks from breaking the header', () => {
    const header = attachment('Pokémon "Best"\r\n (1).mkv');
    expect(header).toMatch(/^[\x20-\x7e]+$/);
    expect(header).toContain('filename="Pok_mon _Best___ (1).mkv"');
    expect(header).toContain("filename*=UTF-8''Pok%C3%A9mon%20%22Best%22%0D%0A%20%281%29.mkv");
  });

  it('escapes names in links', () => {
    const url = new URL(saveSeasonsUrl('Tom & Jerry?', ['Season 1', 'Season 2']), 'http://x');
    expect(url.searchParams.get('show')).toBe('Tom & Jerry?');
    expect(url.searchParams.getAll('season')).toEqual(['Season 1', 'Season 2']);
  });
});

describe('parseRange', () => {
  it('understands the forms browsers use', () => {
    expect(parseRange('bytes=0-', 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 });
    expect(parseRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
  });

  it('ignores what it does not support and refuses what it cannot send', () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange('bytes=-', 100)).toBeNull();
    expect(parseRange('bytes=0-1,5-6', 100)).toBeNull();
    expect(parseRange('bytes=100-', 100)).toBe('invalid');
    expect(parseRange('bytes=9-5', 100)).toBe('invalid');
    expect(parseRange('bytes=-0', 100)).toBe('invalid');
  });
});
