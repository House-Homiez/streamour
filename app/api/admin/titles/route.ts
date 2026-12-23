import { NextRequest, NextResponse } from 'next/server';
import { requireOwner } from '@/lib/auth';
import { jsonError, readJsonObject } from '@/lib/http';
import { findShow } from '@/lib/library';
import { isTitleType } from '@/lib/title-types';
import { setTitleType } from '@/lib/titles';

// PUT ?show=<name> { type }: owners only. Says whether a title is a movie or a TV show. Only
// changes how it is shown: no file moves, and progress, ratings and comments stay as they are.
export async function PUT(request: NextRequest) {
  const auth = await requireOwner();
  if (auth instanceof NextResponse) return auth;
  const body = await readJsonObject(request);
  if (!isTitleType(body?.type)) return jsonError('Choose what this is');
  const show = await findShow(request.nextUrl.searchParams.get('show') ?? '');
  if (!show) return jsonError('That title is not in the library any more', 404);

  await setTitleType(show.name, body.type);
  return NextResponse.json({ success: true });
}
