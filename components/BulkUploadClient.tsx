'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  groupFiles,
  guessLabel,
  labelProblems,
  seasonOf,
  targetFileName,
  type TitleKind,
  type TitleLabel,
} from '@/lib/bulk-upload-rules';
import { formatBytes } from '@/lib/format';
import { Refused, sendFile } from '@/lib/upload-client';
import { UPLOAD_ACCEPT, uploadSizeError } from '@/lib/upload-rules';
import FreeSpace from './FreeSpace';
import { CloseIcon } from './icons';
import { Button } from './ui';

type State = 'waiting' | 'uploading' | 'done' | 'failed';

/** One movie or episode: a video and the subtitles or picture named after it. */
interface Item {
  key: string;
  files: File[]; // the video first
  label: TitleLabel;
  selected: boolean;
  state: State;
  /** Names of the files that have arrived, so a retry only sends the rest. */
  arrived: string[];
  /** Bytes of the file being sent. */
  sent: number;
  message: string | null;
}

const INPUT =
  'h-10 px-3 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-50 focus:outline-none focus:border-red-500 min-w-0 disabled:opacity-60';

const fileKey = (file: File) => `${file.name}:${file.size}`;
const totalSize = (files: File[]) => files.reduce((sum, file) => sum + file.size, 0);

function KindPicker({ value, onChange, disabled }: { value: TitleKind | null; onChange: (kind: TitleKind) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label="Movie or TV show" className="inline-flex p-1 rounded-lg bg-gray-800">
      {(
        [
          ['movie', 'Movie'],
          ['tv', 'TV show'],
        ] as const
      ).map(([kind, label]) => (
        <button
          key={kind}
          type="button"
          aria-pressed={value === kind}
          disabled={disabled}
          onClick={() => onChange(kind)}
          className={`h-8 px-3 rounded-md text-sm font-medium whitespace-nowrap transition-colors disabled:opacity-60 ${
            value === kind ? 'bg-gray-100 text-gray-950' : 'text-gray-300 hover:text-white'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export default function BulkUploadClient({ showNames, freeBytes }: { showNames: string[]; freeBytes: number | null }) {
  const [items, setItems] = useState<Item[]>([]);
  /** Subtitles and pictures without a video of the same name, and unsupported files. */
  const [leftOver, setLeftOver] = useState<File[]>([]);
  const [running, setRunning] = useState(false);
  const [groupShow, setGroupShow] = useState('');
  const [groupSeason, setGroupSeason] = useState('1');
  const abort = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const patch = (key: string, change: Partial<Item>) =>
    setItems(current => current.map(item => (item.key === key ? { ...item, ...change } : item)));
  const relabel = (which: (item: Item) => boolean, change: Partial<TitleLabel>) =>
    setItems(current =>
      current.map(item =>
        which(item) && item.state !== 'done' ? { ...item, label: { ...item.label, ...change }, message: null } : item
      )
    );

  // Closing the page stops the uploads: ask first.
  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running]);

  const open = items.filter(item => item.state !== 'done');
  // What the library had when the page opened, plus what has arrived since.
  const known = useMemo(
    () => [...new Set([...showNames, ...items.filter(item => item.state === 'done').map(item => item.label.title.trim())])],
    [items, showNames]
  );
  const problems = useMemo(() => {
    const pending = items.filter(item => item.state !== 'done');
    const found = labelProblems(
      pending.map(item => ({ label: item.label, videoName: item.files[0].name })),
      known
    );
    return new Map(pending.map((item, i) => [item.key, uploadSizeError(item.files[0].size) ?? found[i]]));
  }, [items, known]);
  const ready = open.filter(item => !problems.get(item.key));
  const selected = open.filter(item => item.selected);
  const done = items.length - open.length;
  const arrivedIn = (list: Item[]) =>
    totalSize(list.flatMap(item => item.files.filter(file => item.arrived.includes(file.name))));
  const arrivedBytes = arrivedIn(items);
  const readyArrived = arrivedIn(ready);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    // Copy first: clearing the picker below empties the FileList itself.
    const added = Array.from(list);
    if (picker.current) picker.current.value = '';
    const seen = new Set(items.flatMap(item => item.files).map(fileKey));
    const fresh = [...leftOver, ...added].filter(file => {
      const key = fileKey(file);
      return seen.has(key) ? false : Boolean(seen.add(key));
    });
    // Subtitles may be picked after their video, so waiting videos are grouped again.
    const waiting = items.filter(item => item.state === 'waiting' && item.arrived.length === 0);
    const { groups, leftOver: rest } = groupFiles([...waiting.flatMap(item => item.files), ...fresh]);
    const before = new Map(waiting.map(item => [item.key, item]));
    const grouped = groups.map(({ video, companions }): Item => {
      const key = fileKey(video);
      const files = [video, ...companions];
      const existing = before.get(key);
      return existing
        ? { ...existing, files }
        : {
            key,
            files,
            label: guessLabel(video.name, known),
            selected: false,
            state: 'waiting',
            arrived: [],
            sent: 0,
            message: null,
          };
    });
    setItems([...items.filter(item => !before.has(item.key)), ...grouped]);
    setLeftOver(rest);
  };

  const start = async () => {
    setRunning(true);
    const controller = new AbortController();
    abort.current = controller;
    for (const item of ready) {
      if (controller.signal.aborted) break;
      const arrived = [...item.arrived];
      patch(item.key, { state: 'uploading', message: null, sent: 0, selected: false });
      try {
        for (const file of item.files) {
          if (arrived.includes(file.name)) continue;
          const target = {
            showName: item.label.title.trim(),
            season: seasonOf(item.label),
            fileName: targetFileName(item.label, item.files[0].name, file.name),
          };
          await sendFile(file, target, controller.signal, sent => patch(item.key, { sent }));
          arrived.push(file.name);
          patch(item.key, { arrived: [...arrived], sent: 0 });
        }
        patch(item.key, { state: 'done' });
      } catch (error) {
        patch(
          item.key,
          controller.signal.aborted
            ? { state: 'waiting', sent: 0, message: 'Stopped' }
            : { state: 'failed', sent: 0, message: error instanceof Refused ? error.message : 'The upload failed' }
        );
      }
    }
    abort.current = null;
    setRunning(false);
  };

  const allSelected = open.length > 0 && selected.length === open.length;

  return (
    <div className="space-y-5">
      <datalist id="bulk-show-names">
        {known.map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>

      <div className="rounded-xl bg-gray-900 ring-1 ring-gray-800 p-4 sm:p-5">
        <p className="text-sm text-gray-300">
          Choose all your files at once, check how each one is labelled, then upload everything together.
        </p>
        <p className="mt-1 text-xs text-gray-400">
          Videos (.mkv, .mp4), plus subtitles (.srt, .vtt) and pictures (.jpg) with the same name as their video. Files
          that already exist are never replaced.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            ref={picker}
            id="bulk-files"
            type="file"
            multiple
            accept={UPLOAD_ACCEPT}
            disabled={running}
            onChange={event => addFiles(event.target.files)}
            className="peer sr-only"
          />
          <label
            htmlFor="bulk-files"
            className="inline-flex items-center h-11 px-4 rounded-lg bg-gray-800 hover:bg-gray-700 text-sm font-semibold cursor-pointer peer-focus-visible:ring-2 peer-focus-visible:ring-red-500 peer-disabled:opacity-50 peer-disabled:cursor-not-allowed"
          >
            {items.length > 0 ? 'Add more files' : 'Choose files'}
          </label>
          {running ? (
            <Button type="button" variant="secondary" onClick={() => abort.current?.abort()}>
              Stop
            </Button>
          ) : (
            <Button type="button" onClick={start} disabled={ready.length === 0}>
              {ready.length > 1 ? `Upload ${ready.length}` : 'Upload'}
            </Button>
          )}
        </div>
        <FreeSpace freeBytes={freeBytes} sentBytes={arrivedBytes} waitingBytes={totalSize(ready.flatMap(item => item.files)) - readyArrived} />
        {items.length > 0 && (
          <p className="mt-3 text-sm text-gray-400" aria-live="polite">
            {running && 'Keep this page open. '}
            {done > 0 && `${done} of ${items.length} uploaded. `}
            {!running && ready.length > 0 && `${ready.length} ready (${formatBytes(totalSize(ready.flatMap(item => item.files)))}). `}
            {!running && open.length > ready.length && (
              <span className="text-rec">{open.length - ready.length} can&apos;t be uploaded until fixed.</span>
            )}
          </p>
        )}
      </div>

      {leftOver.length > 0 && (
        <div className="rounded-xl bg-gray-900 ring-1 ring-gray-800 p-4 text-sm text-gray-300">
          <div className="flex items-start justify-between gap-3">
            <p>
              Won&apos;t be uploaded: no video with the same name was chosen, it already has one of this type, or the type
              isn&apos;t supported.
            </p>
            <Button type="button" variant="secondary" small onClick={() => setLeftOver([])}>
              Dismiss
            </Button>
          </div>
          <p className="mt-2 text-xs text-gray-400 break-words">{leftOver.map(file => file.name).join(', ')}</p>
        </div>
      )}

      {open.length > 1 && !running && (
        <div className="rounded-xl bg-gray-900 ring-1 ring-gray-800 p-4 space-y-3">
          <label className="inline-flex items-center gap-3 text-sm font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setItems(current => current.map(item => ({ ...item, selected: !allSelected && item.state !== 'done' })))}
              className="h-5 w-5 accent-red-600"
            />
            {selected.length > 0 ? `${selected.length} selected` : 'Select all, to label several at once'}
          </label>
          {selected.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm text-gray-400">Label as</span>
                <KindPicker
                  value={selected.every(item => item.label.kind === selected[0].label.kind) ? selected[0].label.kind : null}
                  onChange={kind => relabel(item => item.selected, { kind })}
                />
                <Button type="button" variant="ghost" small onClick={() => setItems(items.filter(item => !item.selected))}>
                  Remove
                </Button>
              </div>
              {selected.every(item => item.label.kind === 'tv') && (
                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={event => {
                    event.preventDefault();
                    relabel(item => item.selected, { title: groupShow.trim(), season: groupSeason });
                  }}
                >
                  <label className="flex-1 min-w-[10rem] text-xs text-gray-400">
                    Show for all of them
                    <input
                      value={groupShow}
                      onChange={event => setGroupShow(event.target.value)}
                      list="bulk-show-names"
                      className={`${INPUT} mt-1 w-full`}
                    />
                  </label>
                  <label className="w-20 text-xs text-gray-400">
                    Season
                    <input
                      value={groupSeason}
                      onChange={event => setGroupSeason(event.target.value)}
                      inputMode="numeric"
                      className={`${INPUT} mt-1 w-full`}
                    />
                  </label>
                  <Button type="submit" variant="secondary" disabled={!groupShow.trim()}>
                    Apply
                  </Button>
                </form>
              )}
            </>
          )}
        </div>
      )}

      <ul className="space-y-3">
        {items.map(item => {
          const problem = problems.get(item.key) ?? null;
          const [video, ...companions] = item.files;
          const size = totalSize(item.files);
          const sent = totalSize(item.files.filter(file => item.arrived.includes(file.name))) + item.sent;
          const percent = item.state === 'done' ? 100 : Math.min(100, Math.floor((sent / Math.max(size, 1)) * 100));
          const locked = running || item.state === 'done' || item.arrived.length > 0;
          return (
            <li key={item.key} className="rounded-xl bg-gray-900 ring-1 ring-gray-800 p-4">
              <div className="flex items-start gap-3">
                {!running && item.state !== 'done' && open.length > 1 && (
                  <input
                    type="checkbox"
                    checked={item.selected}
                    onChange={() => patch(item.key, { selected: !item.selected })}
                    aria-label={`Select ${video.name}`}
                    className="h-5 w-5 shrink-0 accent-red-600"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium break-words">{video.name}</p>
                  <p className="text-xs text-gray-400 mt-0.5 break-words">
                    {formatBytes(size)}
                    {companions.length > 0 && ` · with ${companions.map(file => file.name).join(', ')}`}
                  </p>
                </div>
                {!running && item.state !== 'done' && (
                  <button
                    type="button"
                    onClick={() => setItems(current => current.filter(other => other.key !== item.key))}
                    aria-label={`Remove ${video.name}`}
                    className="shrink-0 -m-1 p-1.5 rounded-lg text-gray-400 hover:text-white"
                  >
                    <CloseIcon />
                  </button>
                )}
              </div>

              {item.state === 'done' ? (
                <p className="mt-2 text-sm text-live">
                  In the library as {item.label.title.trim()}
                  {item.label.kind === 'tv' && ` · Season ${seasonOf(item.label)}`}
                </p>
              ) : (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <KindPicker
                    value={item.label.kind}
                    disabled={locked}
                    onChange={kind => relabel(other => other.key === item.key, { kind })}
                  />
                  <input
                    value={item.label.title}
                    onChange={event => relabel(other => other.key === item.key, { title: event.target.value })}
                    list={item.label.kind === 'tv' ? 'bulk-show-names' : undefined}
                    disabled={locked}
                    aria-label={item.label.kind === 'tv' ? 'Show' : 'Movie title'}
                    placeholder={item.label.kind === 'tv' ? 'Which show?' : 'Movie title (year)'}
                    className={`${INPUT} flex-1 min-w-[11rem]`}
                  />
                  {item.label.kind === 'tv' && (
                    <label className="inline-flex items-center gap-2 text-sm text-gray-400">
                      Season
                      <input
                        value={item.label.season}
                        onChange={event => relabel(other => other.key === item.key, { season: event.target.value })}
                        inputMode="numeric"
                        disabled={locked}
                        className={`${INPUT} w-14 text-center`}
                      />
                    </label>
                  )}
                </div>
              )}

              {item.state !== 'done' && (problem || item.message) && (
                <p className={`mt-2 text-sm ${problem ? 'text-rec' : item.state === 'failed' ? 'text-red-400' : 'text-gray-400'}`}>
                  {problem ?? item.message}
                  {!problem && item.state === 'failed' && !running && '. Press Upload to try again.'}
                </p>
              )}

              {(item.state === 'uploading' || item.state === 'done') && (
                <div className="mt-3 flex items-center gap-3">
                  <div
                    className="flex-1 h-1.5 rounded-full bg-gray-800 overflow-hidden"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    aria-label={video.name}
                  >
                    <div className={`h-full ${item.state === 'done' ? 'bg-live' : 'bg-red-600'}`} style={{ width: `${percent}%` }} />
                  </div>
                  {item.state === 'uploading' && <span className="text-xs text-gray-400 tabular-nums">{percent}%</span>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
