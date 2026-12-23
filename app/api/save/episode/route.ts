import { NextRequest, NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth';
import { fileStream } from '@/lib/file-stream';
import { jsonError } from '@/lib/http';
import { savableEpisode } from '@/lib/save';
import { attachment, parseRange } from '@/lib/save-rules';

/**
 * GET ?key=<episode key>: the original video file, to keep. For members only, so not
 * requireMediaAccess(): a watch party guest may watch but not save.
 */
export async function GET(request: NextRequest) {
  const auth = await requireSession();
  if (auth instanceof NextResponse) {
    return auth;
  }

  const file = await savableEpisode(request.nextUrl.searchParams.get('key'));
  if (!file) {
    return jsonError('No such episode', 404);
  }

  // The tag lets a browser resume an interrupted download, but only of the same file.
  const etag = `"${file.size.toString(16)}-${Math.floor(file.modified.getTime()).toString(16)}"`;
  const ifRange = request.headers.get('if-range');
  const range = ifRange && ifRange !== etag ? null : parseRange(request.headers.get('range'), file.size);
  if (range === 'invalid') {
    return new NextResponse(null, { status: 416, headers: { 'Content-Range': `bytes */${file.size}` } });
  }

  const { start, end } = range ?? { start: 0, end: file.size - 1 };
  return new NextResponse(file.size > 0 ? fileStream(file.filePath, start, end) : null, {
    status: range ? 206 : 200,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': attachment(file.fileName),
      'Content-Length': String(end - start + 1),
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${file.size}` } : {}),
      'Accept-Ranges': 'bytes',
      ETag: etag,
      'Cache-Control': 'private, no-cache',
    },
  });
}
