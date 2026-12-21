import { createHash } from 'node:crypto';
import { AppError } from '@dishpatch/common';
import type { DocumentLink, DocumentUploadSignature } from '@dishpatch/contracts';

/**
 * Courier documents (ID, licence, insurance) on Cloudinary as private "authenticated" files:
 * browsers upload them straight to Cloudinary with a signature from us, and they can only be
 * opened through short-lived signed download links that we hand out to the courier and to ops.
 */
export interface DocumentStore {
  readonly enabled: boolean;
  signUpload(folder: string): DocumentUploadSignature;
  link(file: { publicId: string; format: string; resourceType: string }): DocumentLink;
}

/** How long a document link works. */
const LINK_TTL_SECONDS = 10 * 60;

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

export class DocumentsDisabledError extends AppError {
  constructor() {
    super(
      503,
      'DOCUMENTS_DISABLED',
      'Document upload is not set up on this server (CLOUDINARY_URL).',
    );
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

export function createCloudinaryDocuments(
  credentials: CloudinaryCredentials | null,
  now: () => number = Date.now,
): DocumentStore {
  if (!credentials) {
    return {
      enabled: false,
      signUpload: () => {
        throw new DocumentsDisabledError();
      },
      link: () => {
        throw new DocumentsDisabledError();
      },
    };
  }
  const { cloudName, apiKey, apiSecret } = credentials;
  return {
    enabled: true,
    signUpload(folder) {
      const timestamp = Math.floor(now() / 1000);
      const type = 'authenticated' as const;
      return {
        // "auto" takes photos and PDFs alike.
        uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`,
        apiKey,
        timestamp,
        folder,
        type,
        signature: signParams({ folder, timestamp, type }, apiSecret),
      };
    },
    link({ publicId, format, resourceType }) {
      const timestamp = Math.floor(now() / 1000);
      const expiresAt = timestamp + LINK_TTL_SECONDS;
      // Cloudinary's private download URL (what the SDKs' private_download_url builds).
      const params = {
        public_id: publicId,
        format,
        type: 'authenticated',
        timestamp,
        expires_at: expiresAt,
      };
      const query = new URLSearchParams({
        ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])),
        api_key: apiKey,
        signature: signParams(params, apiSecret),
      });
      return {
        url: `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/download?${query}`,
        expiresAt: new Date(expiresAt * 1000).toISOString(),
      };
    },
  };
}
