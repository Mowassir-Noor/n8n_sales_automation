// Campaign emails: is anything due? No item = the run ends here (one sheet read, every 3 minutes).

// <shared:campaign>
// </shared:campaign>

let manual = false;
try { manual = $('Manual test (Status = Test)').isExecuted; } catch { manual = false; }
const now = $now.toMillis();
const due = $('Read Campaigns').all().map(i => i.json).filter(r => {
  if (!String(r['Row ID'] || '').trim() || String(r['Sent At'] || '').trim()) return false;
  const status = String(r.Status || '').trim();
  if (manual) return status === 'Test';
  const at = sendOnMs(r['Send On']);
  return status === 'Ready' && (at === null || at <= now);
});
return due.length ? [{ json: { manual, rowIds: due.map(r => r['Row ID']) } }] : [];
