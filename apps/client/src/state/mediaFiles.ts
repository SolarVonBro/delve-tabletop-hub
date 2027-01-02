import type { LibraryUpload } from './assetLibrary';

interface Size {
  width: number;
  height: number;
}

/** How large a picture or a video is, in its own pixels; `null` if it cannot be read. */
export function measurePicture(url: string, kind: 'image' | 'video'): Promise<Size | null> {
  return new Promise((resolve) => {
    const known = (width: number, height: number): void =>
      resolve(width > 0 && height > 0 ? { width, height } : null);
    if (kind === 'image') {
      const image = new Image();
      image.onload = () => known(image.naturalWidth, image.naturalHeight);
      image.onerror = () => resolve(null);
      image.src = url;
      return;
    }
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.onloadedmetadata = () => known(video.videoWidth, video.videoHeight);
    video.onerror = () => resolve(null);
    video.src = url;
  });
}

/** A file from the device as the library takes it. */
export async function readUpload(file: File): Promise<LibraryUpload> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = /^(image|video)\//.exec(file.type)?.[1] as 'image' | 'video' | undefined;
  const url = kind ? URL.createObjectURL(file) : null;
  const size = url && kind ? await measurePicture(url, kind) : null;
  if (url) URL.revokeObjectURL(url);
  return { name: file.name, type: file.type || 'application/octet-stream', bytes, ...size };
}
