import type { z } from 'zod';

export type FieldErrors = Record<string, string>;

/**
 * Validates form values with a shared contract schema. Returns the parsed data, or the first
 * message per field (keyed by dotted path, e.g. "address.city").
 */
export function validate<T extends z.ZodType>(
  schema: T,
  values: unknown,
): { data: z.infer<T>; errors: null } | { data: null; errors: FieldErrors } {
  const result = schema.safeParse(values);
  if (result.success) return { data: result.data, errors: null };
  const errors: FieldErrors = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || 'form';
    errors[key] ??= issue.message;
  }
  return { data: null, errors };
}

/** A redirect target from ?next=, only if it stays on this site. */
export function safeNext(next: string | null): string | null {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null;
}
