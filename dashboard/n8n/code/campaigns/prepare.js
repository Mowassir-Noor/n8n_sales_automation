// Campaign emails: the rows to skip (with the reason) and the NEXT email to send, one per run.
// One email per 3-minute run spaces them out, and there is no long loop two runs could both be in.

// <lib:common>
// </lib:common>
// <shared:buildHtml>
// </shared:buildHtml>
// <shared:recipient>
// </shared:recipient>
// <shared:campaign>
// </shared:campaign>

const { manual, rowIds } = $('Anything due?').first().json;
const settings = $('Read Settings').first().json || {};
if (!str(settings['SMTP From']).trim()) throw new Error('Settings could not be read (SMTP From is empty), nothing was sent');
const suppression = sheetRows($('Read Suppression').all());
const all = sheetRows($('Read Campaigns').all()).map(r => normalizeRow(r, CAMPAIGN_HEADERS));
const now = $now.toMillis();
const keyOf = (r) => r.Campaign.trim().toLowerCase() + '|' + r.Email.trim().toLowerCase();
// Already sent, or handed to the mail server by an earlier run ('Sending').
const done = new Set(all.filter(r => r['Sent At'].trim() || r.Status.trim() === 'Sending').map(keyOf));

const out = [];
let picked = false;
for (const r of all) {
  if (rowIds.indexOf(r['Row ID']) === -1) continue;
  const email = r.Email.trim().toLowerCase();
  const at = sendOnMs(r['Send On']);
  let skip = '';
  if (!isEmail(email)) skip = 'Skipped: invalid email';
  else if (isSuppressed(email, suppression)) skip = 'Skipped: on suppression list';
  else if (!manual && done.has(keyOf(r))) skip = 'Skipped: already sent in this campaign';
  else if (!r.Subject.trim() || !r.Body.trim()) skip = 'Skipped: subject or body empty';
  else if (!manual && at === null) skip = 'Skipped: Send On is not a date';
  else if (!manual && at > 0 && now - at > CAMPAIGN_MAX_OVERDUE_MS) skip = 'Skipped: send time passed more than 2 days ago';
  if (!skip) {
    if (picked && !manual) continue;
    picked = true;
  }
  const text = campaignText(r.Body, r.Language, settings);
  out.push({ json: {
    rowId: r['Row ID'], skip, mode: manual ? 'Test' : 'Ready',
    // Test mode: Settings 'Test Email' gets every email, as in WF3 and WF5. Test rows keep their own address.
    to: manual ? email : recipientFor({ Email: email }, settings).to,
    from: settings['SMTP From'], subject: r.Subject.trim(), text, html: buildHtml(text, settings),
  } });
}
return out;
