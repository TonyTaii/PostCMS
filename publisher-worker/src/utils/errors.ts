export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'REPLAY_DETECTED'
  | 'VALIDATION_ERROR'
  | 'DUPLICATE_SLUG'
  | 'SSRF_BLOCKED'
  | 'IMAGE_DOWNLOAD_ERROR'
  | 'IMAGE_INVALID_BINARY'
  | 'IMAGE_TOO_LARGE'
  | 'TEMPLATE_NOT_FOUND'
  | 'RENDER_ERROR'
  | 'BUNNY_AUTH_ERROR'
  | 'BUNNY_UPLOAD_ERROR'
  | 'BUNNY_PURGE_WARNING'
  | 'LOCK_CONFLICT'
  | 'JOB_IN_PROGRESS'
  | 'JOB_NOT_FOUND'
  | 'BATCH_NOT_FOUND'
  | 'RETRY_LIMIT_EXCEEDED'
  | 'INTERNAL_ERROR';

export class PublisherError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly retryable: boolean;

  constructor(code: ErrorCode, message: string, statusCode = 500, retryable = false) {
    super(message);
    this.name = 'PublisherError';
    this.code = code;
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}
