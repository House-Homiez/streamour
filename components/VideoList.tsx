import Link from 'next/link';
import { SaveEpisodeLink } from './SaveButtons';
import { StartPartyButton } from './ShowActions';
import { PlayIcon } from './icons';
import { imageSrcSet, imageUrl } from '@/lib/images';

export interface VideoRow {
  name: string;
  href: string;
  episodeKey: string;
  /** Size of the video file. */
  bytes: number;
  thumbnail: string | null;
  /** 0-100 when the viewer is part-way through it. */
  percent: number | null;
}

const watched = (video: VideoRow) =>
  video.percent !== null && video.percent >= 1 ? `${Math.round(video.percent)}% watched` : '';

/** Videos of a title with their picture, progress and buttons. */
export default function VideoList({
  videos,
  canParty,
  lineFor,
  extraFor,
}: {
  videos: VideoRow[];
  /** Whether the viewer may start watch parties. */
  canParty: boolean;
  /** The line under a video's name, before how much was watched. */
  lineFor?: (index: number) => string;
  extraFor?: (video: VideoRow) => React.ReactNode;
}) {
  return (
    <ol className="mt-4 space-y-1">
      {videos.map((video, index) => (
        <li key={video.episodeKey} className="flex items-center gap-3 sm:gap-4 p-2 -mx-2 rounded-xl hover:bg-gray-900">
          <Link
            href={video.href}
            prefetch={false}
            className="group relative block w-28 sm:w-44 shrink-0 aspect-video rounded-lg overflow-hidden bg-gray-800"
            aria-label={`Play ${video.name}`}
          >
            {video.thumbnail && (
              // eslint-disable-next-line @next/next/no-img-element -- resized by our own /api/img
              <img
                src={imageUrl(video.thumbnail, 320)}
                srcSet={imageSrcSet(video.thumbnail, [160, 320])}
                sizes="(min-width: 640px) 176px, 112px"
                alt=""
                width={320}
                height={180}
                loading={index < 4 ? 'eager' : 'lazy'}
                decoding="async"
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="w-9 h-9 rounded-full bg-canvas/80 group-hover:bg-red-600 flex items-center justify-center transition-colors">
                <PlayIcon width={16} height={16} className="ml-0.5" />
              </span>
            </span>
            {video.percent !== null && (
              <span className="absolute inset-x-0 bottom-0 h-1 bg-gray-700/80">
                <span className="block h-full bg-red-500" style={{ width: `${Math.max(3, video.percent)}%` }} />
              </span>
            )}
          </Link>
          <div className="min-w-0 flex-1">
            <Link href={video.href} prefetch={false} className="block font-semibold text-sm sm:text-base leading-snug hover:text-red-300 line-clamp-2">
              {video.name}
            </Link>
            {(lineFor || watched(video)) && (
              <p className="text-xs text-gray-400 mt-0.5">
                {[lineFor?.(index), watched(video)].filter(Boolean).join(' · ')}
              </p>
            )}
            {extraFor && <div className="flex flex-wrap items-center gap-2 mt-2">{extraFor(video)}</div>}
          </div>
          <div className="flex flex-col sm:flex-row gap-2 shrink-0">
            <SaveEpisodeLink episodeKey={video.episodeKey} name={video.name} bytes={video.bytes} />
            {canParty && (
              <StartPartyButton episodeKey={video.episodeKey} label="" size="icon" className="shrink-0" />
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
