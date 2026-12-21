// DB - Campaign action: the 200 answer after the write, with the campaign's rows (same shape as reply() in _lib).
const plan = $('Plan Campaign').first().json;
const body = { ok: true, rows: plan.result };
try {
  const j = $('Log Campaign Change').first().json;
  if (j && j.error) body.warnings = ['The Log row could not be written: ' + String(j.error.message || j.error)];
} catch {
  // Log node did not run
}
return [{ json: { respond: true, status: 200, body, requestId: plan.requestId, store: true } }];
