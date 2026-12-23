import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth';
import { jsonError } from '@/lib/http';
import { findShow } from '@/lib/library';
import { zipEntries } from '@/lib/save';
import { attachment, zipFileName } from '@/lib/save-rules';
import { zipSize, zipStream } from '@/lib/zip-stream';

/** GET ?show=<name>&season=<name>&season=…: those seasons as one ZIP. Members only. */
export async function GET(request: NextRequest) {
  const auth = await requireSession();
  if (auth instanceof NextResponse) {
    return auth;
  }

  const query = request.nextUrl.searchParams;
  const show = await findShow(query.get('show') ?? '');
  const wanted = new Set(query.getAll('season'));
  const seasons = show?.seasons.map(season => season.name).filter(name => wanted.has(name)) ?? [];
  if (!show || seasons.length === 0 || seasons.length !== wanted.size) {
    return jsonError('No such season', 404);
  }

  const entries = await zipEntries(show, seasons);
  if (entries.length === 0) {
    return jsonError('No such season', 404);
  }
  return new NextResponse(zipStream(entries), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': attachment(zipFileName(show.name, seasons, seasons.length === show.seasons.length)),
      'Content-Length': String(zipSize(entries)),
      'Accept-Ranges': 'none',
      'Cache-Control': 'private, no-store',
    },
  });
}
