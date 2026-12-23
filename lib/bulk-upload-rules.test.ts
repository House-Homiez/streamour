import { describe, expect, it } from 'vitest';
import { groupFiles, guessLabel, knownTitle, labelProblems, seasonOf, targetFileName, type TitleLabel } from './bulk-upload-rules';

const movie = (title: string): TitleLabel => ({ kind: 'movie', title, season: '1' });
const tv = (title: string, season = '1'): TitleLabel => ({ kind: 'tv', title, season });

describe('guessLabel', () => {
  it('recognises movies and tidies their names', () => {
    const titles = {
      'Knives.Out.2019.1080p.BluRay.x264.mkv': 'Knives Out (2019)',
      'Back To The Future (1985).mp4': 'Back To The Future (1985)',
      'The Matrix [1999] 4K.mkv': 'The Matrix (1999)',
      'Blade Runner 2049 2017 2160p.mkv': 'Blade Runner 2049 (2017)',
      '1917.2019.1080p.mkv': '1917 (2019)',
      '2001 A Space Odyssey.mkv': '2001 A Space Odyssey',
      '12 Angry Men 1957.mp4': '12 Angry Men (1957)',
      'The Dark Knight.mkv': 'The Dark Knight',
      'Up.1080p.WEB-DL.mkv': 'Up',
    };
    for (const [file, title] of Object.entries(titles)) {
      expect(guessLabel(file), file).toEqual(movie(title));
    }
  });

  it('recognises episodes, with their show and season', () => {
    expect(guessLabel('Rick.and.Morty.S03E07.1080p.mkv')).toEqual(tv('Rick and Morty', '3'));
    expect(guessLabel('The Office - 2x05 - Halloween.mp4')).toEqual(tv('The Office', '2'));
    expect(guessLabel('Show Name Season 4 Episode 2.mkv')).toEqual(tv('Show Name', '4'));
  });

  it('leaves the show open when the name does not say', () => {
    expect(guessLabel('01 - Pilot.mkv')).toEqual(tv('', '1'));
    expect(guessLabel('S02E01 - Return.mkv')).toEqual(tv('', '2'));
  });

  it("uses the library's own spelling", () => {
    expect(guessLabel('rick.and.morty.s01e01.mkv', ['Rick and Morty']).title).toBe('Rick and Morty');
    expect(knownTitle('Knives Out (2019)', ['Knives Out 2019'])).toBe('Knives Out 2019');
    expect(knownTitle('Knives Out', ['Knives Out 2019'])).toBeNull();
  });
});

describe('groupFiles', () => {
  const files = (...names: string[]) => names.map(name => ({ name }));

  it('keeps subtitles and pictures with their video, in any order', () => {
    const { groups, leftOver } = groupFiles(files('A.srt', 'A.mkv', 'B.en.srt', 'b.mp4', 'A.jpg', 'C.srt', 'notes.txt'));
    expect(groups.map(group => [group.video.name, ...group.companions.map(file => file.name)])).toEqual([
      ['A.mkv', 'A.srt', 'A.jpg'],
      ['b.mp4', 'B.en.srt'],
    ]);
    expect(leftOver.map(file => file.name)).toEqual(['C.srt', 'notes.txt']);
  });

  it('sets a second subtitle file of the same type aside', () => {
    expect(groupFiles(files('A.mkv', 'A.en.srt', 'A.fr.srt')).leftOver).toEqual([{ name: 'A.fr.srt' }]);
  });
});

describe('where files go', () => {
  it('names a movie after its title and leaves episodes alone', () => {
    expect(targetFileName(movie('Up (2009)'), 'up.1080p.mkv', 'up.1080p.en.SRT')).toBe('Up (2009).srt');
    expect(targetFileName(tv('Show'), '01 - Pilot.mkv', '01 - Pilot.mkv')).toBe('01 - Pilot.mkv');
    expect(targetFileName(tv('Show'), '01 - Pilot.mkv', '01 - Pilot.en.srt')).toBe('01 - Pilot.srt');
    expect(seasonOf(movie('Up'))).toBe(1);
    expect(seasonOf(tv('Show', ' 3 '))).toBe(3);
  });
});

describe('labelProblems', () => {
  const check = (items: [TitleLabel, string][], known: string[] = []) =>
    labelProblems(items.map(([label, videoName]) => ({ label, videoName })), known);

  it('passes a good mix', () => {
    expect(
      check([[movie('Up (2009)'), 'up.mkv'], [tv('Show'), '01.mkv'], [tv('Show'), '02.mkv'], [tv('Show', '2'), '01.mkv']], ['Show'])
    ).toEqual([null, null, null, null]);
  });

  it('asks for what is missing or wrong', () => {
    const [noTitle, noShow, badSeason, blankSeason, badName] = check([
      [movie(' '), 'a.mkv'], [tv(''), 'b.mkv'], [tv('Show', 'x'), 'c.mkv'], [tv('Show', ''), 'd.mkv'], [movie('What/If'), 'e.mkv'],
    ]);
    expect(noTitle).toMatch(/title/);
    expect(noShow).toMatch(/which show/);
    expect(badSeason).toMatch(/season/);
    expect(blankSeason).toMatch(/season/);
    expect(badName).not.toBeNull();
  });

  it('catches movies the library has and clashes within the list', () => {
    const problems = check(
      [[movie('Knives Out (2019)'), 'a.mkv'], [movie('Up'), 'b.mkv'], [movie('up'), 'c.mp4'], [tv('rick and morty'), 'd.mkv']],
      ['Knives Out 2019', 'Rick and Morty']
    );
    expect(problems[0]).toMatch(/Already in the library/);
    expect(problems[1]).toBeNull();
    expect(problems[2]).toMatch(/same name/);
    expect(problems[3]).toMatch(/calls this show "Rick and Morty"/);
  });

  it('catches one show spelled two ways', () => {
    const problems = check([[tv('Other Show'), '1.mkv'], [tv('other show'), '2.mkv'], [tv('Other Show'), '3.mkv']]);
    expect(problems[0]).toBeNull();
    expect(problems[1]).toMatch(/Spelled "Other Show"/);
    expect(problems[2]).toBeNull();
  });
});
