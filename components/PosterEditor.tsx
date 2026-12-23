'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CloseIcon, PictureIcon } from './icons';
import { Button } from './ui';
import { api, errorMessage } from '@/lib/api-client';
import { POSTER_HEIGHT, POSTER_WIDTH, posterCrop, type PosterState } from '@/lib/poster-rules';

/** Centre-crops the chosen image to 2:3 and shrinks it to a JPEG no wider than a poster is served. */
async function toPosterJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Could not read that image. Try another JPEG or PNG.');
  });
  const crop = posterCrop(bitmap.width, bitmap.height);
  const scale = Math.min(1, POSTER_WIDTH / crop.width); // never enlarge
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(crop.width * scale));
  canvas.height = Math.max(1, Math.min(POSTER_HEIGHT, Math.round(crop.height * scale)));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot process images');
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Could not process that image'))), 'image/jpeg', 0.88);
  });
}

const EXPLANATION: Record<PosterState, string> = {
  uploaded: 'This poster was uploaded here.',
  original: 'This poster came with the media files. Removing it only hides it, so you can bring it back.',
  hidden: 'The poster that came with the media files is hidden.',
  none: 'This show has no poster yet.',
};

/** Owners: a button on the show's poster that opens a dialog to upload, remove or restore it. */
export default function PosterEditor({
  showName,
  state,
  hasOriginal,
}: {
  showName: string;
  state: PosterState;
  hasOriginal: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const url = `/api/admin/posters?${new URLSearchParams({ show: showName })}`;
  const close = () => dialog.current?.close();

  const save = async (change: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await change();
      router.refresh();
      close();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const upload = (file: File) =>
    save(async () => {
      const response = await fetch(url, { method: 'PUT', body: await toPosterJpeg(file) }).catch(() => {
        throw new Error('Could not reach the server. Check your connection.');
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Could not save the poster');
      }
    });
  const use = (choice: 'original' | 'none') => save(() => api(url, { method: 'PATCH', body: { use: choice } }));

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setError(null);
          dialog.current?.showModal();
        }}
        aria-haspopup="dialog"
        aria-label="Change poster"
        title="Change poster"
        className="absolute bottom-1.5 right-1.5 inline-flex h-10 w-10 items-center justify-center rounded-lg bg-canvas/80 hover:bg-canvas text-white transition-colors"
      >
        <PictureIcon />
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="poster-title"
        onMouseDown={event => {
          if (event.target === event.currentTarget) close();
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-gray-950 text-gray-50 border border-gray-800 backdrop:bg-black/70"
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-gray-800">
          <div className="min-w-0">
            <h2 id="poster-title" className="text-lg font-semibold">
              Poster
            </h2>
            <p className="text-sm text-gray-400 truncate">{showName}</p>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="p-1.5 -mr-1.5 rounded-lg text-gray-400 hover:text-white">
            <CloseIcon />
          </button>
        </div>
        <div className="px-5 py-5 space-y-4">
          <p className="text-sm text-gray-300">
            {EXPLANATION[state]}
            {state === 'uploaded' && hasOriginal && ' Removing it brings back the one that came with the media files.'}
          </p>
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png"
            className="hidden"
            aria-label="Poster image"
            onChange={event => {
              const file = event.target.files?.[0];
              if (file) upload(file);
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? 'Saving…' : state === 'uploaded' || state === 'original' ? 'Upload a new one' : 'Upload a poster'}
            </Button>
            {state === 'uploaded' && (
              <Button type="button" variant="danger" disabled={busy} onClick={() => use('original')}>
                Remove
              </Button>
            )}
            {state === 'original' && (
              <Button type="button" variant="danger" disabled={busy} onClick={() => use('none')}>
                Remove
              </Button>
            )}
            {state === 'hidden' && (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => use('original')}>
                Bring back the original
              </Button>
            )}
          </div>
          {error ? (
            <p className="text-sm text-red-400" role="alert">
              {error}
            </p>
          ) : (
            <p className="text-xs text-gray-500">JPEG or PNG. It is cropped to a 2:3 poster shape.</p>
          )}
        </div>
      </dialog>
    </>
  );
}
