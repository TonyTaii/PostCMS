import { PublisherError } from '../utils/errors.js';
import type { PublisherStore } from './store.js';
import type { BatchSummary, JobRecord } from '../types.js';

const MAX_RETRIES = 3;

export async function getJobOrThrow(jobId: string, store: PublisherStore): Promise<JobRecord> {
  const job = await store.getJob(jobId);
  if (!job) {
    throw new PublisherError('JOB_NOT_FOUND', `Job "${jobId}" not found`, 404, false);
  }
  return job;
}

export async function getBatchSummaryOrThrow(batchId: string, store: PublisherStore): Promise<BatchSummary> {
  const summary = await store.getBatchSummary(batchId);
  if (!summary) {
    throw new PublisherError('BATCH_NOT_FOUND', `Batch "${batchId}" not found`, 404, false);
  }
  return summary;
}

export async function prepareJobRetry(jobId: string, store: PublisherStore): Promise<JobRecord> {
  const job = await getJobOrThrow(jobId, store);
  if (job.status === 'PUBLISHED') {
    return job;
  }
  if (job.error_code === 'VALIDATION_ERROR' || job.error_code === 'DUPLICATE_SLUG') {
    throw new PublisherError(
      'VALIDATION_ERROR',
      `Job "${jobId}" failed with non-retryable error (${job.error_code}): ${job.error_message || ''}`,
      400,
      false
    );
  }
  if (job.attempts >= MAX_RETRIES) {
    throw new PublisherError(
      'RETRY_LIMIT_EXCEEDED',
      `Job "${jobId}" has already reached max retry attempts (${MAX_RETRIES})`,
      409,
      false
    );
  }
  const updated: JobRecord = {
    ...job,
    status: 'RETRYING',
    updated_at: new Date().toISOString()
  };
  await store.upsertJob(updated);
  return updated;
}
