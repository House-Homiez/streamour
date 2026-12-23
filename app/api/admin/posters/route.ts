import { NextRequest, NextResponse } from 'next/server';
import { requireOwner } from '@/lib/auth';
import { jsonError, readJsonObject } from '@/lib/http';
import { findShow } from '@/lib/library';
import { POSTER_MAX_BYTES, posterImageType } from '@/lib/poster-rules';
import { hidePoster, resetPoster, uploadPoster } from '@/lib/posters';

const showIn = (request: NextRequest) => findShow(request.nextUrl.searchParams.get('show') ?? '');

// PUT ?show=<name> (raw image bytes): owners only. Sets the show's poster. The browser crops
// and shrinks it first (components/PosterEditor.tsx), so anything large is refused.
export async function PUT(request: NextRequest) {
  const auth = await requireOwner();
  if (auth instanceof NextResponse) return auth;
  const show = await showIn(request);
  if (!show) return jsonError('That show is not in the library any more', 404);

  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > POSTER_MAX_BYTES) return jsonError('That picture is too large', 413);
  const data = new Uint8Array(await request.arrayBuffer());
  if (data.length > POSTER_MAX_BYTES) return jsonError('That picture is too large', 413);
  // Trust the bytes, not the Content-Type header.
  const mime = posterImageType(data);
  if (!mime) return jsonError('Use a JPEG or PNG image');

  await uploadPoster(show.name, mime, data);
  return NextResponse.json({ success: true });
}

// PATCH ?show=<name> { use }: owners only. "original" drops an uploaded poster and brings back
// the one from the media files, if any; "none" shows the placeholder instead of that one.
export async function PATCH(request: NextRequest) {
  const auth = await requireOwner();
  if (auth instanceof NextResponse) return auth;
  const body = await readJsonObject(request);
  if (body?.use !== 'original' && body?.use !== 'none') return jsonError('Invalid request');
  const show = await showIn(request);
  if (!show) return jsonError('That show is not in the library any more', 404);

  // With no original there is nothing to hide: dropping the upload is enough.
  if (body.use === 'none' && show.thumbnail) await hidePoster(show.name);
  else await resetPoster(show.name);
  return NextResponse.json({ success: true });
}
