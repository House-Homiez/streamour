'use client';

import { useRef, useState } from 'react';
import { seasonError, showFolderError } from '@/lib/download-rules';
import { UPLOAD_ACCEPT, uploadFileNameError, uploadSizeError } from '@/lib/upload-rules';
import { formatBytes } from '@/lib/format';
import { guessLabel } from '@/lib/bulk-upload-rules';
import { TITLE_TYPES, type LibraryTitle, type TitleType } from '@/lib/title-types';
import FreeSpace from './FreeSpace';
import TypePicker from './TypePicker';
import { Refused, sendFile } from '@/lib/upload-client';

type ItemState = 'waiting' | 'uploading' | 'done' | 'failed' | 'cancelled';

interface Item {
  key: string;
  file: File;
  state: ItemState;
  sent: number;
  message: string | null;
}

const INPUT =
  'h-11 px-3 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-50 focus:outline-none focus:border-red-500 min-w-0';

export default function UploadClient({ titles, freeBytes }: { titles: LibraryTitle[]; freeBytes: number | null }) {
  const [showName, setShowName] = useState('');
  const [chosenType, setChosenType] = useState<TitleType>('tv');
  const [season, setSeason] = useState('1');
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  // A title the library has keeps its type; a new one is what the uploader says.
  const existing = titles.find(title => title.name === showName);
  const type = existing?.type ?? chosenType;
  const { hasSeasons, noun } = TITLE_TYPES[type];

  const update = (key: string, change: Partial<Item>) =>
    setItems(current => current.map(item => (item.key === key ? { ...item, ...change } : item)));

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    // Copy first: clearing the picker below empties the FileList itself.
    const files = Array.from(list);
    // Nothing filled in yet: start from what the first video's name says.
    const video = files.find(file => /\.(mkv|mp4)$/i.test(file.name));
    if (video && showName === '' && items.length === 0) {
      const label = guessLabel(video.name, titles.map(title => title.name));
      setChosenType(label.kind);
      setShowName(label.title);
      setSeason(label.season);
    }
    setItems(current => {
      const known = new Set(current.map(item => item.key));
      const added: Item[] = [];
      for (const file of files) {
        const key = `${file.name}:${file.size}`;
        if (known.has(key)) continue;
        known.add(key);
        const problem = uploadFileNameError(file.name) ?? uploadSizeError(file.size);
        added.push({ key, file, state: problem ? 'failed' : 'waiting', sent: 0, message: problem });
      }
      return [...current, ...added];
    });
    if (picker.current) picker.current.value = '';
  };

  const start = async () => {
    const seasonNumber = !hasSeasons ? 1 : season.trim() === '' ? NaN : Number(season);
    const problem = showFolderError(showName) ?? seasonError(seasonNumber);
    if (problem) {
      setFormError(problem);
      return;
    }
    setFormError(null);
    setRunning(true);
    const controller = new AbortController();
    abort.current = controller;
    for (const item of items) {
      if (item.state !== 'waiting' || controller.signal.aborted) continue;
      update(item.key, { state: 'uploading', message: null });
      try {
        await sendFile(item.file, { showName, type, season: seasonNumber, fileName: item.file.name }, controller.signal, sent => update(item.key, { sent }));
        update(item.key, { state: 'done', sent: item.file.size });
      } catch (error) {
        if (controller.signal.aborted) {
          update(item.key, { state: 'cancelled', message: 'Cancelled' });
        } else {
          update(item.key, {
            state: 'failed',
            message: error instanceof Refused ? error.message : 'The upload failed',
          });
        }
      }
    }
    abort.current = null;
    setRunning(false);
  };

  const waiting = items.filter(item => item.state === 'waiting').length;

  return (
    <div className="space-y-6">
      <datalist id="upload-show-names">
        {titles.map(({ name }) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      <div className="rounded-xl bg-gray-900 ring-1 ring-gray-800 p-4 sm:p-5">
        <TypePicker value={type} onChange={setChosenType} disabled={running || existing !== undefined} />
        <div className="mt-4 flex flex-wrap gap-3">
          <label className="flex-1 min-w-[12rem] text-xs text-gray-400">
            {hasSeasons ? 'Show' : 'Title'}
            <input
              value={showName}
              onChange={event => setShowName(event.target.value)}
              list="upload-show-names"
              disabled={running}
              placeholder={hasSeasons ? 'Pick a show or type a new name' : 'Movie title (year)'}
              className={`${INPUT} mt-1 w-full`}
            />
          </label>
          {hasSeasons && (
            <label className="w-24 text-xs text-gray-400">
              Season
              <input
                value={season}
                onChange={event => setSeason(event.target.value)}
                inputMode="numeric"
                disabled={running}
                className={`${INPUT} mt-1 w-full`}
              />
            </label>
          )}
        </div>
        <p className="mt-2 text-xs text-gray-400">
          {existing
            ? `Adds to the ${noun} already in the library. `
            : showName !== ''
              ? `A new ${noun} will be created with this name. `
              : ''}
          Video files (.mkv, .mp4), plus subtitles (.srt, .vtt) and pictures (.jpg) with the same name as their video.
          Files that already exist are never replaced.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            ref={picker}
            id="upload-files"
            type="file"
            multiple
            accept={UPLOAD_ACCEPT}
            onChange={event => addFiles(event.target.files)}
            className="sr-only"
          />
          <label
            htmlFor="upload-files"
            className="inline-flex items-center h-11 px-4 rounded-lg bg-gray-800 hover:bg-gray-700 text-sm font-semibold cursor-pointer focus-within:ring-2 focus-within:ring-red-500"
          >
            Choose files
          </label>
          {running ? (
            <button
              type="button"
              onClick={() => abort.current?.abort()}
              className="inline-flex items-center h-11 px-4 rounded-lg bg-gray-800 hover:bg-gray-700 text-sm font-semibold"
            >
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={start}
              disabled={waiting === 0}
              className="inline-flex items-center h-11 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-semibold disabled:opacity-50"
            >
              {waiting > 1 ? `Upload ${waiting} files` : 'Upload'}
            </button>
          )}
        </div>
        <FreeSpace
          freeBytes={freeBytes}
          sentBytes={items.reduce((sum, item) => sum + (item.state === 'done' ? item.file.size : 0), 0)}
          waitingBytes={items.reduce((sum, item) => sum + (item.state === 'waiting' || item.state === 'uploading' ? item.file.size : 0), 0)}
        />
        {formError && <p className="mt-3 text-sm text-red-400">{formError}</p>}
      </div>

      {items.length > 0 && (
        <ul className="space-y-3">
          {items.map(item => {
            const percent = item.file.size > 0 ? Math.floor((item.sent / item.file.size) * 100) : 0;
            return (
              <li key={item.key} className="rounded-xl bg-gray-900 ring-1 ring-gray-800 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium break-words">{item.file.name}</div>
                    <div
                      className={`text-xs mt-0.5 ${
                        item.state === 'failed' ? 'text-red-400' : item.state === 'done' ? 'text-live' : 'text-gray-400'
                      }`}
                    >
                      {item.state === 'done'
                        ? `In the library · ${formatBytes(item.file.size)}`
                        : item.state === 'uploading'
                          ? `Uploading · ${percent}% of ${formatBytes(item.file.size)}`
                          : (item.message ?? `Ready · ${formatBytes(item.file.size)}`)}
                    </div>
                  </div>
                  {!running && item.state !== 'done' && (
                    <button
                      type="button"
                      onClick={() => setItems(current => current.filter(other => other.key !== item.key))}
                      className="shrink-0 h-9 px-3 rounded-lg bg-gray-800 hover:bg-gray-700 text-sm font-medium"
                    >
                      Remove
                    </button>
                  )}
                </div>
                {(item.state === 'uploading' || item.state === 'done') && (
                  <div
                    className="mt-3 h-1.5 rounded-full bg-gray-800 overflow-hidden"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    aria-label={item.file.name}
                  >
                    <div
                      className={`h-full ${item.state === 'done' ? 'bg-live' : 'bg-red-600'}`}
                      style={{ width: `${item.state === 'done' ? 100 : percent}%` }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
