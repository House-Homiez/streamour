import Link from 'next/link';
import { TITLE_TYPES, type TitleType } from '@/lib/title-types';

/** "All / Movies / TV shows", as plain links. Nothing when there is only one type to show. */
export default function TypeFilter({
  types,
  current,
  hrefFor,
  className = '',
}: {
  /** The types the library has. */
  types: TitleType[];
  current: TitleType | null;
  hrefFor: (type: TitleType | null) => string;
  className?: string;
}) {
  if (types.length < 2) return null;
  const options = [
    { type: null, label: 'All' },
    ...types.map(type => ({ type, label: TITLE_TYPES[type].plural })),
  ];
  return (
    <nav aria-label="Movies or TV" className={className}>
      <span className="inline-flex p-1 rounded-full bg-gray-900 ring-1 ring-gray-800">
        {options.map(({ type, label }) => (
          <Link
            key={label}
            href={hrefFor(type)}
            prefetch={false}
            aria-current={type === current ? 'true' : undefined}
            className={`h-9 px-4 inline-flex items-center rounded-full text-sm font-medium whitespace-nowrap ${
              type === current ? 'bg-gray-100 text-gray-950' : 'text-gray-300 hover:text-white'
            }`}
          >
            {label}
          </Link>
        ))}
      </span>
    </nav>
  );
}
