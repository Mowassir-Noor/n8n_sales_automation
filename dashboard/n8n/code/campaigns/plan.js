// DB - Campaign action: compare with the current Campaigns tab and plan the write.
// Output: a reply item (next: 'respond'), or { next: 'append' | 'update', rows, result, log, requestId }.

// <lib:common>
// </lib:common>
// <shared:campaign>
// </shared:campaign>

const req = $('Validate Request').first().json.req;
const rid = req.requestId;
const asReply = (item) => Object.assign(item, { next: 'respond' });
const readFail = readFailure($, ['Read Campaigns']);
if (readFail) return [{ json: asReply(readFailureReply(readFail, rid)) }];

const now = nowInfo($now);
const tab = sheetRows($('Read Campaigns').all()).map(r => normalizeRow(r, CAMPAIGN_HEADERS));
const key = (s) => s.trim().toLowerCase();
const mine = tab.filter(r => key(r.Campaign) === key(req.campaign));
const log = (before, after) => logRow({ nowIso: now.iso, leadId: '', company: req.campaign, step: 'campaign_' + req.action, before, after, actor: req.actor });

if (req.action === 'create') {
  if (mine.length) return [{ json: asReply(reply(422, { errors: ['There is already a campaign called "' + mine[0].Campaign + '". Choose another name.'] }, rid)) }];
  // Row IDs continue the C001-01 numbering.
  const last = tab.reduce((m, r) => Math.max(m, Number((/^C(\d+)-/.exec(r['Row ID']) || [])[1]) || 0), 0);
  const prefix = 'C' + String(last + 1).padStart(3, '0') + '-';
  const status = req.draft ? 'Draft' : 'Ready';
  const rows = req.rows.map((r, i) => Object.assign({ 'Row ID': prefix + String(i + 1).padStart(2, '0'), Campaign: req.campaign }, r, {
    'Send On': req.sendOn, Status: status, 'Sent At': '', 'Message ID': '', Note: 'Created in the dashboard by ' + req.actor,
  }));
  return [{ json: { respond: false, next: 'append', requestId: rid, rows, result: rows, log: log({}, { recipients: rows.length, status, sendOn: req.sendOn || 'now' }) } }];
}

if (!mine.length) return [{ json: asReply(reply(422, { errors: ['There is no campaign called "' + req.campaign + '"'] }, rid)) }];
const open = mine.filter(r => r['Sent At'].trim() === '' && (/^(draft|ready)$/i.test(r.Status.trim()) || (req.action === 'send' && /^failed/i.test(r.Status.trim()))));
if (!open.length) return [{ json: asReply(reply(422, { errors: ['Nothing in this campaign is waiting to be sent'] }, rid)) }];
const change = req.action === 'send' ? { Status: 'Ready', 'Send On': req.sendOn } : { Status: 'Cancelled' };
const ids = new Set(open.map(r => r['Row ID']));
return [{
  json: {
    respond: false,
    next: 'update',
    requestId: rid,
    rows: open.map(r => Object.assign({ 'Row ID': r['Row ID'] }, change)),
    result: mine.map(r => (ids.has(r['Row ID']) ? Object.assign({}, r, change) : r)),
    log: log({ status: Array.from(new Set(open.map(r => r.Status))).join(', ') }, Object.assign({ recipients: open.length }, change)),
  },
}];
