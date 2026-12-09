/**
 * Batch Execution Lock, Safe Time-Budget Guard, and Time-Driven Trigger Continuation.
 * Ensures two Apps Script runs never pick the same job and stops safely before the 6-minute limit.
 */

const SAFE_EXECUTION_BUDGET_MS = 240000; // 4 minutes safe budget (Apps Script max is 6 minutes)

function withBatchLock_(fn, timeoutMs) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(timeoutMs || 20000)) {
    throw new Error('Một tiến trình Publish Batch khác đang chạy. Vui lòng đợi giây lát rồi thử lại.');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function createExecutionBudget_(maxMs) {
  const startedAt = Date.now();
  const limit = maxMs || SAFE_EXECUTION_BUDGET_MS;
  return {
    hasTimeRemaining: function (bufferMs) {
      return (Date.now() - startedAt) < (limit - (bufferMs || 20000));
    },
    elapsedMs: function () {
      return Date.now() - startedAt;
    }
  };
}

function scheduleBatchContinuation_(delayMs) {
  clearBatchContinuationTriggers_();
  ScriptApp.newTrigger('processPublishingBatchTrigger_')
    .timeBased()
    .after(delayMs || 60000)
    .create();
}

function clearBatchContinuationTriggers_() {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function (t) {
    if (t.getHandlerFunction() === 'processPublishingBatchTrigger_') {
      ScriptApp.deleteTrigger(t);
    }
  });
}
