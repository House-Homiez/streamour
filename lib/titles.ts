// What each title in the library is: a movie or a TV show (lib/title-types.ts). Kept in the
// database when someone said so, otherwise guessed from the files. The files never move.

import { db } from './db';
import { findShow, scanLibrary, type Show } from './library';
import { factsAbout, guessTitleType, isTitleType, type LibraryTitle, type TitleFacts, type TitleType } from './title-types';

/** The types people chose, by title. */
export async function storedTypes(): Promise<Map<string, TitleType>> {
  const rows = await db.title.findMany();
  return new Map(rows.flatMap(row => (isTitleType(row.type) ? [[row.name, row.type] as const] : [])));
}

export function typeOf(show: Show, stored: ReadonlyMap<string, TitleType>): TitleType {
  return stored.get(show.name) ?? guessTitleType(show);
}

/** A labelled title that is still on its way. */
const awaited = (type: TitleType): TitleFacts => ({ type, videoCount: 0, mainVideo: null });

/** Every title in the library, plus labelled ones that are still on their way (no videos yet). */
export async function titleFacts(): Promise<Map<string, TitleFacts>> {
  const [shows, stored] = await Promise.all([scanLibrary(), storedTypes()]);
  const facts = new Map<string, TitleFacts>([...stored].map(([name, type]) => [name, awaited(type)]));
  for (const show of shows) facts.set(show.name, factsAbout(show, typeOf(show, stored)));
  return facts;
}

/** What the library has, for the forms that add to it. */
export async function libraryTitles(): Promise<LibraryTitle[]> {
  const [shows, stored] = await Promise.all([scanLibrary(), storedTypes()]);
  return shows.map(show => ({ name: show.name, type: typeOf(show, stored) }));
}

/** One title, or undefined when it is neither in the library nor labelled. */
export async function factsOf(name: string): Promise<TitleFacts | undefined> {
  const [show, row] = await Promise.all([findShow(name), db.title.findUnique({ where: { name } })]);
  const stored = row && isTitleType(row.type) ? row.type : null;
  if (!show) return stored ? awaited(stored) : undefined;
  return factsAbout(show, stored ?? guessTitleType(show));
}

export async function setTitleType(name: string, type: TitleType): Promise<void> {
  await db.title.upsert({
    where: { name },
    update: { type, updatedAt: new Date() },
    create: { name, type },
  });
}

/**
 * Keeps what the person adding a title said it is. Only for a title the library doesn't have
 * yet: changing an existing one is up to owners.
 */
export async function labelNewTitle(name: string, type: TitleType): Promise<void> {
  if (!(await findShow(name))) await setTitleType(name, type);
}

/** For a title that was deleted: whatever gets its name next is asked about again. */
export async function forgetTitle(name: string): Promise<void> {
  await db.title.deleteMany({ where: { name } });
}
