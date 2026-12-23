import { NextRequest, NextResponse } from 'next/server';
import { requireOwner } from '@/lib/auth';
import { jsonError, readJsonObject } from '@/lib/http';
import { deleteMedia, MediaDeleteError } from '@/lib/media-delete';

// DELETE { target }: owners only. Deletes a show ("Show"), a season ("Show/Season 1") or
// an episode ("Show/Season 1/01 - Name.mkv") from the server for good.
export async function DELETE(request: NextRequest) {
  const auth = await requireOwner();
  if (auth instanceof NextResponse) return auth;
  const body = await readJsonObject(request);
  if (!body) return jsonError('Invalid request');
  try {
    return NextResponse.json(await deleteMedia(body.target, auth.user));
  } catch (error) {
    if (error instanceof MediaDeleteError) return jsonError(error.message, error.status);
    console.error('Deleting from the library failed:', error);
    return jsonError('Could not delete everything. Reload the page to see what is left.', 500);
  }
}
