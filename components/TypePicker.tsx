'use client';

import { TITLE_TYPE_KEYS, TITLE_TYPES, type TitleType } from '@/lib/title-types';

/** Picks what a title is: a movie or a TV show. */
export default function TypePicker({
  value,
  onChange,
  disabled,
  size = 'md',
}: {
  /** Null when several titles are being labelled and they differ. */
  value: TitleType | null;
  onChange: (type: TitleType) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
}) {
  return (
    <div role="group" aria-label="Movie or TV show" className="inline-flex p-1 rounded-lg bg-gray-800 ring-1 ring-gray-700">
      {TITLE_TYPE_KEYS.map(type => (
        <button
          key={type}
          type="button"
          aria-pressed={value === type}
          disabled={disabled}
          onClick={() => {
            if (type !== value) onChange(type);
          }}
          className={`${size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-9 px-3 text-sm'} rounded-md font-medium whitespace-nowrap disabled:opacity-60 ${
            value === type ? 'bg-gray-100 text-gray-950' : 'text-gray-300 hover:text-white'
          }`}
        >
          {TITLE_TYPES[type].label}
        </button>
      ))}
    </div>
  );
}
