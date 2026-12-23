import { describe, expect, it } from 'vitest';
import { imageUrl } from './images';
import { parseUploadedPoster, posterCrop, posterImageType, posterState, uploadedPosterUrl } from './poster-rules';

const bytes = (...start: number[]) => new Uint8Array([...start, ...new Array(16).fill(0)]);

describe('posterImageType', () => {
  it('accepts JPEG and PNG by their bytes, and nothing else', () => {
    expect(posterImageType(bytes(0xff, 0xd8, 0xff))).toBe('image/jpeg');
    expect(posterImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png');
    expect(posterImageType(new TextEncoder().encode('RIFF0000WEBPVP8 '))).toBeNull();
    expect(posterImageType(new TextEncoder().encode('<svg onload="alert(1)"/>'))).toBeNull();
    expect(posterImageType(new Uint8Array())).toBeNull();
  });
});

describe('uploaded poster URLs', () => {
  it('survive the trip through the image route', () => {
    const url = uploadedPosterUrl('Who? 100% & Co', '0123456789ab');
    const resized = imageUrl(url, 320);
    expect(resized).toBe('/api/img/Who%3F%20100%25%20%26%20Co/poster-0123456789ab.jpg?w=320');
    const relative = decodeURIComponent(resized.replace('/api/img/', '').split('?')[0]);
    expect(parseUploadedPoster(relative)).toEqual({ showName: 'Who? 100% & Co', version: '0123456789ab' });
  });

  it('are not confused with real files', () => {
    expect(parseUploadedPoster('Show/thumbnail.jpg')).toBeNull();
    expect(parseUploadedPoster('Show/poster-final.jpg')).toBeNull();
    expect(parseUploadedPoster('Show/Season 1/poster-0123456789ab.jpg')).toBeNull();
  });
});

describe('posterState', () => {
  const original = '/api/media/Show/thumbnail.jpg';
  const uploaded = uploadedPosterUrl('Show', '0123456789ab');
  it('tells the four cases apart', () => {
    expect(posterState({ thumbnail: original, originalPoster: original })).toBe('original');
    expect(posterState({ thumbnail: uploaded, originalPoster: original })).toBe('uploaded');
    expect(posterState({ thumbnail: uploaded, originalPoster: null })).toBe('uploaded');
    expect(posterState({ thumbnail: null, originalPoster: original })).toBe('hidden');
    expect(posterState({ thumbnail: null, originalPoster: null })).toBe('none');
  });
});

describe('posterCrop', () => {
  it('takes the largest centred 2:3 part', () => {
    expect(posterCrop(1000, 1500)).toEqual({ x: 0, y: 0, width: 1000, height: 1500 });
    expect(posterCrop(1920, 1080)).toEqual({ x: 600, y: 0, width: 720, height: 1080 });
    expect(posterCrop(600, 1500)).toEqual({ x: 0, y: 300, width: 600, height: 900 });
  });
});
