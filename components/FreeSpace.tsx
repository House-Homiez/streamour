import { formatBytes } from '@/lib/format';
import { usableBytes } from '@/lib/storage-rules';

/**
 * How much room the server has for uploads. `freeBytes` is from when the page opened,
 * `sentBytes` what this page has added since, `waitingBytes` what is still to come.
 */
export default function FreeSpace({
  freeBytes,
  sentBytes,
  waitingBytes,
}: {
  freeBytes: number | null;
  sentBytes: number;
  waitingBytes: number;
}) {
  if (freeBytes === null) return null;
  const usable = usableBytes(freeBytes - sentBytes);
  return waitingBytes > usable ? (
    <p role="alert" className="mt-3 text-sm text-rec">
      These files need {formatBytes(waitingBytes)}, but the server only has room for {formatBytes(usable)}.
    </p>
  ) : (
    <p className="mt-3 text-sm text-gray-400">{formatBytes(usable)} available on the server.</p>
  );
}
