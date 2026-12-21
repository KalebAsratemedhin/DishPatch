import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';
import type { SerializedError } from '@reduxjs/toolkit';
import type { ApiErrorBody } from '@dishpatch/contracts';

type AnyError = FetchBaseQueryError | SerializedError | undefined | unknown;

function body(error: AnyError): ApiErrorBody['error'] | undefined {
  if (error && typeof error === 'object' && 'data' in error) {
    return (error.data as Partial<ApiErrorBody> | undefined)?.error;
  }
  return undefined;
}

/** The API's error code (e.g. ADDRESS_NOT_FOUND), if any. */
export function errorCode(error: AnyError): string | undefined {
  return body(error)?.code;
}

/** The API's error details (e.g. the problems behind ORDER_INVALID), if any. */
export function errorDetails<T>(error: AnyError): T | undefined {
  return (body(error) as { details?: T } | undefined)?.details;
}

export function errorStatus(error: AnyError): number | string | undefined {
  return error && typeof error === 'object' && 'status' in error
    ? (error.status as number | string)
    : undefined;
}

/** A message to show for a failed request. */
export function errorMessage(error: AnyError, fallback = 'Something went wrong. Try again.') {
  const status = errorStatus(error);
  if (status === 'FETCH_ERROR' || status === 'TIMEOUT_ERROR') {
    return 'Dishpatch could not be reached. Check your connection and try again.';
  }
  return body(error)?.message ?? fallback;
}
