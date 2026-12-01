import { InternalServerErrorException } from '@nestjs/common';
import { safeFetch, SafeFetchOptions } from '../safe-fetch/safe-fetch';

/** Options of the fetches below; `trustedHost` only for constant hosts. */
export type MediaFetchOptions = Pick<SafeFetchOptions, 'trustedHost'>;

export function isYouTubeVideo(url: string): boolean {
  const youtubeRegex =
    /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)\/(watch\?v=|embed\/|v\/|.+\?v=)?([^&\n?#]+)/;
  return youtubeRegex.test(url);
}

export async function isVideo(
  url: string,
  options: MediaFetchOptions = {},
): Promise<boolean> {
  const response = await safeFetch(url, { ...options, method: 'HEAD' });
  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }
  return response.headers.get('Content-Type')?.startsWith('video') || false;
}

export async function isPeerTubeVideo(
  url: string,
  options: MediaFetchOptions = {},
): Promise<boolean> {
  try {
    const response = await safeFetch(url, {
      ...options,
      maxBytes: 5 * 1024 * 1024,
    });
    if (!response.ok) throw new Error('Failed to fetch the URL');

    const htmlContent = response.text();
    return htmlContent.includes(
      '<meta property="og:platform" content="PeerTube">',
    );
  } catch (error) {
    console.error(
      `Error checking PeerTube meta tag: ${error.detail ?? error.message}`,
    );
    return false;
  }
}

export async function getYoutubeThumbnail(id: string): Promise<Buffer> {
  const response = await safeFetch(
    `https://img.youtube.com/vi/${encodeURIComponent(id)}/default.jpg`,
  );
  if (!response.ok) throw new Error('Failed to fetch YouTube thumbnail');
  return response.body;
}

export async function getPeerTubeThumbnail(
  url: string,
  videoId: string,
): Promise<Buffer> {
  const baseDomain = new URL(url).origin;
  const apiURL = `${baseDomain}/api/v1/videos/${videoId}`;
  const response = await safeFetch(apiURL);

  if (!response.ok) {
    throw new Error('Failed to fetch PeerTube video details');
  }

  const data = response.json();
  let thumbnailUrl = data.thumbnailPath;
  if (!thumbnailUrl.startsWith('http')) {
    thumbnailUrl = `${baseDomain}${thumbnailUrl}`;
  }

  const thumbnailResponse = await safeFetch(thumbnailUrl);
  if (!thumbnailResponse.ok) {
    throw new Error('Failed to fetch PeerTube thumbnail');
  }

  const contentType = thumbnailResponse.headers.get('Content-Type');
  if (!contentType?.startsWith('image/')) {
    throw new Error('Fetched data is not a valid image');
  }

  return thumbnailResponse.body;
}

export async function getPeerTubeVideoDetails(
  url: string,
  videoId: string,
): Promise<any> {
  const baseDomain = new URL(url).origin;
  const apiURL = `${baseDomain}/api/v1/videos/${videoId}`;
  const response = await safeFetch(apiURL);

  if (!response.ok) {
    throw new Error('Failed to fetch PeerTube video details');
  }

  const data = response.json();
  return data;
}

export function getYouTubeVideoID(url: string): string | null {
  const youtubeRegex =
    /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/(?:watch\?v=|embed\/|v\/|.+\?v=)|youtu\.be\/)([^&\n?#]+)/;
  const match = url.match(youtubeRegex);
  return match ? match[1] : null;
}

type YoutubeMetadata = {
  title: string;
  durationSeconds: number;
  thumbnails: Record<string, { url: string; width: number; height: number }>;
};

// ISO 8601 PT#H#M#S -> seconds
export const iso8601ToSeconds = (iso: string): number => {
  const re = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/;
  const [, d, h, m, s] = iso.match(re) || [];
  const dd = d ? parseInt(d, 10) : 0;
  const hh = h ? parseInt(h, 10) : 0;
  const mm = m ? parseInt(m, 10) : 0;
  const ss = s ? parseInt(s, 10) : 0;
  return dd * 86400 + hh * 3600 + mm * 60 + ss;
};

export const fetchYouTubeMeta = async (
  videoId: string,
): Promise<YoutubeMetadata | null> => {
  const apiKey = process.env.YOUTUBE_API_KEY as string;
  if (!apiKey) {
    throw new InternalServerErrorException('Youtube API key is empty');
  }
  const response = await safeFetch(
    `https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(
      videoId,
    )}&part=snippet,contentDetails&key=${apiKey}`,
  );
  if (!response.ok) return null;
  const youtubevideoData = response.json();
  if (!youtubevideoData.items?.length) return null;

  const item = youtubevideoData.items[0];
  return {
    title: item.snippet.title,
    durationSeconds: iso8601ToSeconds(item.contentDetails.duration),
    thumbnails: item.snippet.thumbnails,
  };
};

// The official API doesn't give actual video width/height.
// We’ll assume 16:9
export const computeCanvasSize = (targetHeight = 1500) => {
  const height = targetHeight;
  const width = Math.round((targetHeight * 16) / 9);
  return { width, height };
};

export function getPeerTubeVideoID(url: string): string | null {
  const peerTubeRegex = /(?:videos\/watch|w)\/([a-zA-Z0-9-]+)/;
  const match = url.match(peerTubeRegex);
  return match ? match[1] : null;
}

export async function isImage(
  url: string,
  options: MediaFetchOptions = {},
): Promise<boolean> {
  try {
    const response = await safeFetch(url, { ...options, method: 'HEAD' });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return response.headers.get('Content-Type')?.startsWith('image') || false;
  } catch (error) {
    console.error(`Error getting image: ${error.detail ?? error.message}`);
    return false;
  }
}
