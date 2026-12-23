'use client';

import { useRef, useState } from 'react';
import { CloseIcon, DownloadIcon } from './icons';
import { Button } from './ui';
import { formatBytes } from '@/lib/format';
import { saveEpisodeUrl, saveSeasonsUrl } from '@/lib/save-rules';

export interface SavableSeason {
  name: string;
  episodeCount: number;
  bytes: number;
}

const BIG_BUTTON =
  'inline-flex items-center justify-center gap-2 h-11 px-4 rounded-lg bg-gray-800 hover:bg-gray-700 text-sm font-semibold whitespace-nowrap transition-colors';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Saves one episode to the viewer's device. A plain link, so it works without script. */
export function SaveEpisodeLink({
  episodeKey,
  name,
  bytes,
  big = false,
}: {
  episodeKey: string;
  name: string;
  bytes: number;
  /** With a label, for the row of buttons at the top of the page. */
  big?: boolean;
}) {
  const label = `Download ${name} (${formatBytes(bytes)})`;
  return (
    <a
      href={saveEpisodeUrl(episodeKey)}
      download
      title={label}
      aria-label={label}
      className={
        big
          ? BIG_BUTTON
          : 'inline-flex items-center justify-center h-10 w-10 shrink-0 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-50 transition-colors'
      }
    >
      <DownloadIcon />
      {big && 'Download'}
    </a>
  );
}

/** Opens a dialog to pick seasons and saves them to the viewer's device as one ZIP. */
export function SaveSeasonsButton({
  showName,
  seasons,
  currentSeason,
}: {
  showName: string;
  seasons: SavableSeason[];
  /** Ticked when the dialog opens. */
  currentSeason: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);

  const chosen = seasons.filter(season => picked.includes(season.name));
  const everything = chosen.length === seasons.length;
  const bytes = chosen.reduce((sum, season) => sum + season.bytes, 0);
  const episodeCount = chosen.reduce((sum, season) => sum + season.episodeCount, 0);
  const url = saveSeasonsUrl(
    showName,
    chosen.map(season => season.name)
  );

  const open = () => {
    setPicked([currentSeason]);
    setConfirming(false);
    dialog.current?.showModal();
  };
  const close = () => dialog.current?.close();
  const toggle = (name: string) =>
    setPicked(names => (names.includes(name) ? names.filter(other => other !== name) : [...names, name]));

  const downloadLink = (label: string) => (
    <a
      href={url}
      download
      onClick={close}
      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg font-medium whitespace-nowrap bg-red-600 hover:bg-red-700 text-white transition-colors"
    >
      <DownloadIcon /> {label}
    </a>
  );

  return (
    <>
      <button type="button" onClick={open} aria-haspopup="dialog" className={BIG_BUTTON}>
        <DownloadIcon /> Download
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="save-title"
        onMouseDown={event => {
          if (event.target === event.currentTarget) close();
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-md max-h-[85vh] rounded-2xl bg-gray-950 text-gray-50 border border-gray-800 backdrop:bg-black/70"
      >
        <div className="flex max-h-[calc(85vh-2px)] flex-col">
          <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-gray-800">
            <div className="min-w-0">
              <h2 id="save-title" className="text-lg font-semibold">
                {confirming ? 'Download every season?' : 'Download seasons'}
              </h2>
              <p className="text-sm text-gray-400 truncate">{showName}</p>
            </div>
            <button type="button" onClick={close} aria-label="Close" className="p-1.5 -mr-1.5 rounded-lg text-gray-400 hover:text-white">
              <CloseIcon />
            </button>
          </div>

          {confirming ? (
            <div className="px-5 py-5 text-sm text-gray-300 space-y-3">
              <p>
                This downloads the whole show: {plural(seasons.length, 'season')}, {plural(episodeCount, 'episode')},{' '}
                <strong className="text-gray-50 whitespace-nowrap">{formatBytes(bytes)}</strong>.
              </p>
              <p>
                You need that much free space, and it can take a long time. If it is interrupted it starts again from the
                beginning, so a few seasons at a time is safer.
              </p>
            </div>
          ) : (
            <fieldset className="min-h-0 overflow-y-auto px-3 py-3">
              <legend className="sr-only">Seasons to download</legend>
              <label className="flex items-center gap-3 px-2 py-2.5 rounded-lg hover:bg-gray-900 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={everything}
                  onChange={() => setPicked(everything ? [] : seasons.map(season => season.name))}
                  className="h-5 w-5 accent-red-600"
                />
                All seasons
              </label>
              {seasons.map(season => (
                <label key={season.name} className="flex items-center gap-3 px-2 py-2.5 rounded-lg hover:bg-gray-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={picked.includes(season.name)}
                    onChange={() => toggle(season.name)}
                    className="h-5 w-5 accent-red-600"
                  />
                  <span className="flex-1">{season.name}</span>
                  <span className="text-sm text-gray-400">
                    {plural(season.episodeCount, 'episode')} · {formatBytes(season.bytes)}
                  </span>
                </label>
              ))}
            </fieldset>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-t border-gray-800">
            <p className="text-sm text-gray-400" aria-live="polite">
              {confirming ? '' : chosen.length === 0 ? 'Nothing selected' : `${plural(episodeCount, 'episode')} · ${formatBytes(bytes)}`}
            </p>
            <div className="flex gap-2">
              {confirming ? (
                <>
                  <Button type="button" variant="secondary" onClick={() => setConfirming(false)}>
                    Back
                  </Button>
                  {downloadLink('Download everything')}
                </>
              ) : chosen.length === 0 ? (
                <Button type="button" disabled>
                  Download
                </Button>
              ) : everything && seasons.length > 1 ? (
                <Button type="button" onClick={() => setConfirming(true)}>
                  Download…
                </Button>
              ) : (
                downloadLink('Download')
              )}
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}
