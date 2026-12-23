import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/auth';
import { jsonError, readJsonObject } from '@/lib/http';
import { createUpload, UploadError } from '@/lib/uploads';

// POST { showName, type, season, fileName, size }: open an upload of one file into
// "<showName>/Season <season>/" (season 1 for a movie). `type` is what a new title is; an
// existing one keeps its own. Needs "can upload shows" or "can bulk upload".
export async function POST(request: NextRequest) {
  const auth = await requirePermission('upload', 'bulkUpload');
  if (auth instanceof NextResponse) return auth;
  const body = await readJsonObject(request);
  if (!body) return jsonError('Invalid request');
  try {
    return NextResponse.json(
      await createUpload(auth.user.id, {
        showName: body.showName,
        type: body.type,
        season: body.season,
        fileName: body.fileName,
        size: body.size,
      })
    );
  } catch (error) {
    if (error instanceof UploadError) return jsonError(error.message, error.status, error.extra);
    console.error('Opening an upload failed:', error);
    return jsonError('Could not start the upload', 500);
  }
}
