import Link from 'next/link';
import AppShell from '@/components/AppShell';
import BulkUploadClient from '@/components/BulkUploadClient';
import { PageHeader } from '@/components/ui';
import UploadClient from '@/components/UploadClient';
import { driveSpace } from '@/lib/storage';
import { libraryTitles } from '@/lib/titles';
import { uploadsConfigured } from '@/lib/uploads';
import { requireViewer } from '@/lib/viewer';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Upload - Streamour' };

export default async function UploadPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { menu } = await requireViewer();
  const { upload, bulkUpload } = menu.permissions;
  const allowed = upload || bulkUpload;
  const configured = uploadsConfigured();
  const titles = allowed && configured ? await libraryTitles() : [];
  const freeBytes = allowed && configured ? ((await driveSpace())?.free ?? null) : null;
  // ?bulk=1 when both are allowed; otherwise whichever one is.
  const bulk = bulkUpload && (!upload || (await searchParams).bulk === '1');

  return (
    <AppShell me={menu} width="max-w-3xl">
      <PageHeader
        title="Upload"
        subtitle={
          bulk
            ? 'Add many movies and episodes from this computer at once. Each appears in the library when its upload finishes.'
            : 'Add a movie, or episodes of a show, from this computer. They appear in the library when the upload finishes.'
        }
      />
      {!allowed ? (
        <p className="rounded-xl bg-gray-900 ring-1 ring-gray-800 p-5 text-gray-300">
          Your account can&apos;t upload movies or shows. An owner can turn that on for you on the Users page.
        </p>
      ) : !configured ? (
        <p className="rounded-xl bg-gray-900 ring-1 ring-gray-800 p-5 text-gray-300">
          Uploads are not set up on this server.
        </p>
      ) : (
        <>
          {upload && bulkUpload && (
            <nav aria-label="Kind of upload" className="inline-flex p-1 mb-6 rounded-full bg-gray-900 ring-1 ring-gray-800">
              {[
                { href: '/upload', label: 'One title', current: !bulk },
                { href: '/upload?bulk=1', label: 'Bulk upload', current: bulk },
              ].map(tab => (
                <Link
                  key={tab.href}
                  href={tab.href}
                  aria-current={tab.current ? 'page' : undefined}
                  className={`h-9 px-4 inline-flex items-center rounded-full text-sm font-medium whitespace-nowrap ${
                    tab.current ? 'bg-gray-100 text-gray-950' : 'text-gray-300 hover:text-white'
                  }`}
                >
                  {tab.label}
                </Link>
              ))}
            </nav>
          )}
          {bulk ? (
            <BulkUploadClient showNames={titles.map(title => title.name)} freeBytes={freeBytes} />
          ) : (
            <UploadClient titles={titles} freeBytes={freeBytes} />
          )}
        </>
      )}
    </AppShell>
  );
}
