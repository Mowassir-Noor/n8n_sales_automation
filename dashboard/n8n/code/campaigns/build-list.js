// DB - Campaigns: every row of the Campaigns tab.

// <lib:common>
// </lib:common>
// <shared:campaign>
// </shared:campaign>

const readFail = readFailure($, ['Read Campaigns']);
if (readFail) return [{ json: readFailureReply(readFail, '') }];
const rows = sheetRows($('Read Campaigns').all())
  .map(r => normalizeRow(r, CAMPAIGN_HEADERS))
  .filter(r => r['Row ID'].trim() !== '');
return [{ json: reply(200, { ok: true, rows }, '', false) }];
