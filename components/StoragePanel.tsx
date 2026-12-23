'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { api, errorMessage } from '@/lib/api-client';
import { formatBytes, plural } from '@/lib/format';
import { percentLabel, type StorageEpisode, type StorageReport, type StorageShow } from '@/lib/storage-rules';
import { TITLE_TYPES, type TitleType } from '@/lib/title-types';
import { ChevronRightIcon, TrashIcon } from './icons';
import { Button, Card, Notice } from './ui';

const FIRST_SHOWS = 8;

const episodesOf = (show: StorageShow) => show.seasons.reduce((sum, season) => sum + season.episodes.length, 0);

/** What the confirmation is about. */
interface Doomed {
  key: string;
  title: string;
  /** "6 seasons, 61 episodes" */
  contents: string;
  bytes: number;
}

function DriveBar({ report }: { report: StorageReport }) {
  const { drive, videoBytes, copyBytes } = report;
  if (!drive) return <p className="text-sm text-gray-400">The size of the drive could not be read.</p>;
  const used = drive.total - drive.free;
  const parts = [
    { label: 'Movies and shows', bytes: videoBytes, color: 'bg-red-600' },
    { label: 'Converted copies', bytes: copyBytes, color: 'bg-rec' },
    { label: 'Everything else', bytes: Math.max(0, used - videoBytes - copyBytes), color: 'bg-gray-500' },
    { label: 'Free', bytes: drive.free, color: 'bg-gray-800 ring-1 ring-inset ring-gray-700' },
  ];
  return (
    <>
      <p className="text-2xl font-extrabold tabular-nums">{formatBytes(drive.free)} free</p>
      <p className="text-sm text-gray-400">
        of {formatBytes(drive.total)}. Movies and shows take up {percentLabel(videoBytes + copyBytes, drive.total)}, with their
        converted copies.
      </p>
      <div className="mt-4 flex h-3 gap-0.5 rounded-full overflow-hidden" aria-hidden="true">
        {parts
          .filter(part => part.bytes > 0)
          .map(part => (
            <div key={part.label} className={`${part.color} min-w-1`} style={{ flexGrow: part.bytes / drive.total, flexBasis: 0 }} />
          ))}
      </div>
      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {parts.map(part => (
          <div key={part.label} className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${part.color}`} aria-hidden="true" />
            <dt className="text-gray-400">{part.label}</dt>
            <dd className="font-medium tabular-nums">{formatBytes(part.bytes)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Row({
  name,
  detail,
  bytes,
  copyBytes,
  level,
  open,
  onToggle,
  onDelete,
}: {
  name: string;
  detail?: string;
  bytes: number;
  copyBytes: number;
  level: 0 | 1 | 2;
  /** Undefined when there is nothing to open. */
  open?: boolean;
  onToggle?: () => void;
  onDelete?: () => void;
}) {
  const text = (
    <span className="min-w-0 flex-1 text-left">
      <span className={`block break-words ${level === 0 ? 'font-semibold' : 'text-sm'}`}>{name}</span>
      {detail && <span className="block text-xs text-gray-400">{detail}</span>}
    </span>
  );
  return (
    <div className={`flex items-center gap-3 py-2 ${['', 'pl-5', 'pl-10'][level]}`}>
      {onToggle ? (
        <button type="button" onClick={onToggle} aria-expanded={open} className="min-w-0 flex-1 flex items-center gap-2 min-h-10 rounded-lg hover:text-red-300">
          <ChevronRightIcon width={16} height={16} className={`shrink-0 text-gray-500 transition-transform ${open ? 'rotate-90' : ''}`} />
          {text}
        </button>
      ) : (
        <div className="min-w-0 flex-1 flex items-center gap-2 min-h-10 pl-6">{text}</div>
      )}
      <span className="shrink-0 text-right text-sm tabular-nums">
        {formatBytes(bytes + copyBytes)}
        {copyBytes > 0 && <span className="block text-xs text-gray-400">{formatBytes(copyBytes)} is a copy</span>}
      </span>
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete ${name}`}
          title={`Delete ${name}`}
          className="shrink-0 h-10 w-10 inline-flex items-center justify-center rounded-lg text-gray-400 hover:bg-gray-800 hover:text-red-400"
        >
          <TrashIcon />
        </button>
      )}
    </div>
  );
}

export default function StoragePanel({
  report,
  types,
  canDelete,
}: {
  report: StorageReport;
  /** What each title is, by name. */
  types: Record<string, TitleType>;
  canDelete: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  const [doomed, setDoomed] = useState<Doomed | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Once the text is in place, so that the keyboard starts on Cancel.
  useEffect(() => {
    if (doomed) dialog.current?.showModal();
  }, [doomed]);

  const toggle = (key: string) =>
    setOpened(current => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const ask = (target: Doomed) => {
    setDoomed(target);
    setError(null);
    setMessage(null);
  };
  const askFor = (target: Doomed) => (canDelete ? () => ask(target) : undefined);

  const confirm = async () => {
    if (!doomed) return;
    setDeleting(true);
    setError(null);
    try {
      const { freedBytes } = await api<{ freedBytes: number }>('/api/admin/storage', {
        method: 'DELETE',
        body: { target: doomed.key },
      });
      dialog.current?.close();
      setMessage(`Deleted ${doomed.title}. That freed ${formatBytes(freedBytes)}.`);
      startRefresh(() => router.refresh());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const shows = showAll ? report.shows : report.shows.slice(0, FIRST_SHOWS);

  return (
    <Card title="Storage">
      <DriveBar report={report} />

      {message && (
        <div className="mt-5">
          <Notice kind="success">{message}</Notice>
        </div>
      )}

      <ul className={`mt-5 border-t border-gray-800 divide-y divide-gray-800 ${refreshing ? 'opacity-60' : ''}`}>
        {shows.map(show => {
          const episodes = episodesOf(show);
          const type = TITLE_TYPES[types[show.key] ?? 'tv'];
          const contents = type.hasSeasons
            ? `${plural(show.seasons.length, 'season')}, ${plural(episodes, 'episode')}`
            : plural(episodes, 'video');
          const videoRow = (episode: StorageEpisode, level: 1 | 2, what: string) => (
            <li key={episode.key}>
              <Row
                level={level}
                name={episode.name}
                bytes={episode.bytes}
                copyBytes={episode.copyBytes}
                onDelete={askFor({ key: episode.key, title: episode.name, contents: what, bytes: episode.bytes + episode.copyBytes })}
              />
            </li>
          );
          // One video: nothing to open.
          const single = episodes === 1;
          const open = opened.has(show.key);
          return (
            <li key={show.key}>
              <Row
                level={0}
                name={show.key}
                detail={single ? type.label : `${type.label} · ${contents}`}
                bytes={show.bytes}
                copyBytes={show.copyBytes}
                open={open}
                onToggle={single ? undefined : () => toggle(show.key)}
                onDelete={askFor({
                  key: show.key,
                  title: show.key,
                  contents: single ? 'the video' : `the whole ${type.noun}: ${contents}`,
                  bytes: show.bytes + show.copyBytes,
                })}
              />
              {!single && open && !type.hasSeasons && (
                <ul className="pb-2">
                  {show.seasons.flatMap(season => season.episodes.map(episode => videoRow(episode, 1, `one video of ${show.key}`)))}
                </ul>
              )}
              {!single && open && type.hasSeasons && (
                <ul className="pb-2">
                  {show.seasons.map(season => (
                    <li key={season.key}>
                      <Row
                        level={1}
                        name={season.name}
                        detail={plural(season.episodes.length, 'episode')}
                        bytes={season.bytes}
                        copyBytes={season.copyBytes}
                        open={opened.has(season.key)}
                        onToggle={() => toggle(season.key)}
                        onDelete={askFor({
                          key: season.key,
                          title: `${show.key}, ${season.name}`,
                          contents: `the season: ${plural(season.episodes.length, 'episode')}`,
                          bytes: season.bytes + season.copyBytes,
                        })}
                      />
                      {opened.has(season.key) && (
                        <ul>
                          {season.episodes.map(episode => videoRow(episode, 2, `one episode of ${show.key}, ${season.name}`))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
        {report.shows.length === 0 && <li className="py-4 text-sm text-gray-400">The library is empty.</li>}
      </ul>

      {report.shows.length > FIRST_SHOWS && (
        <Button type="button" variant="secondary" small className="mt-3" onClick={() => setShowAll(!showAll)}>
          {showAll ? 'Show fewer' : `Show all ${report.shows.length}`}
        </Button>
      )}
      <p className="mt-4 text-xs text-gray-400">
        A converted copy is made the first time an .mkv is played, so browsers can show it.
        {!canDelete && ' Deleting is not set up on this server.'}
      </p>

      <dialog
        ref={dialog}
        onClose={() => setDoomed(null)}
        aria-labelledby="delete-title"
        onCancel={event => {
          if (deleting) event.preventDefault();
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-gray-950 text-gray-50 border border-gray-800 backdrop:bg-black/70"
      >
        {doomed && (
          <div className="p-5">
            <h2 id="delete-title" className="text-lg font-semibold break-words">
              Delete {doomed.title}?
            </h2>
            <div className="mt-3 space-y-3 text-sm text-gray-300">
              <p>
                This deletes {doomed.contents}, <strong className="text-gray-50 whitespace-nowrap">{formatBytes(doomed.bytes)}</strong>
                , with its subtitles and pictures.
              </p>
              <p>
                <strong className="text-gray-50">It can&apos;t be undone.</strong> To get it back you would have to upload or
                download it again. Ratings and comments are kept in case you do.
              </p>
            </div>
            {error && (
              <div className="mt-4">
                <Notice kind="error">{error}</Notice>
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Button type="button" variant="secondary" disabled={deleting} onClick={() => dialog.current?.close()}>
                Cancel
              </Button>
              <Button type="button" disabled={deleting} onClick={confirm}>
                {deleting ? 'Deleting…' : 'Delete for good'}
              </Button>
            </div>
          </div>
        )}
      </dialog>
    </Card>
  );
}
