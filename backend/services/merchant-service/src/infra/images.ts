import { createHash } from 'node:crypto';
import { AppError } from '@dishpatch/common';
import type { ImageUploadSignature, MenuImage } from '@dishpatch/contracts';

/** Menu images: browsers upload straight to Cloudinary with a signature from us. */
export interface ImageStore {
  readonly enabled: boolean;
  /** Signs one direct upload into `folder`. */
  signUpload(folder: string): ImageUploadSignature;
  /** Delivery URLs for an uploaded image (null when images are not configured). */
  urls(publicId: string): MenuImage | null;
}

export interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

/** Reads Cloudinary's standard `cloudinary://<api_key>:<api_secret>@<cloud_name>` URL. */
export function parseCloudinaryUrl(value: string | undefined): CloudinaryCredentials | null {
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'cloudinary:' || !url.username || !url.password || !url.hostname) {
    throw new Error(
      'CLOUDINARY_URL must look like cloudinary://<api_key>:<api_secret>@<cloud_name>',
    );
  }
  return {
    cloudName: url.hostname,
    apiKey: decodeURIComponent(url.username),
    apiSecret: decodeURIComponent(url.password),
  };
}

export class ImagesDisabledError extends AppError {
  constructor() {
    super(503, 'IMAGES_DISABLED', 'Image upload is not set up on this server (CLOUDINARY_URL).');
  }
}

/**
 * Cloudinary signing: SHA-1 of the signed parameters, sorted and joined as a query string, followed
 * by the API secret. https://cloudinary.com/documentation/authentication_signatures
 */
export function signParams(params: Record<string, string | number>, apiSecret: string): string {
  const payload = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');
  return createHash('sha1')
    .update(payload + apiSecret)
    .digest('hex');
}

export function createCloudinaryImages(
  credentials: CloudinaryCredentials | null,
  now: () => number = Date.now,
): ImageStore {
  if (!credentials) {
    return {
      enabled: false,
      signUpload: () => {
        throw new ImagesDisabledError();
      },
      urls: () => null,
    };
  }
  const { cloudName, apiKey, apiSecret } = credentials;
  const deliver = (transform: string, publicId: string) =>
    `https://res.cloudinary.com/${cloudName}/image/upload/${transform}/${publicId}`;
  return {
    enabled: true,
    signUpload(folder) {
      const timestamp = Math.floor(now() / 1000);
      return {
        uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
        apiKey,
        timestamp,
        folder,
        signature: signParams({ folder, timestamp }, apiSecret),
      };
    },
    urls: (publicId) => ({
      publicId,
      url: deliver('c_fill,w_800,h_600,g_auto,f_auto,q_auto', publicId),
      thumbUrl: deliver('c_fill,w_160,h_160,g_auto,f_auto,q_auto', publicId),
    }),
  };
}
