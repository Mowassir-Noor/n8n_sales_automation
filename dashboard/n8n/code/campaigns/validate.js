// DB - Campaign action: check the request.
//   create  { campaign, sendOn, draft, rows: [{ Name, Email, Company, Lead ID, Language, Subject, Body }] }
//   send    { campaign, sendOn }   start (or re-time) everything not sent yet
//   cancel  { campaign }           stop everything not sent yet
// Output: a reply item, or { respond: false, req }.

// <lib:common>
// </lib:common>
// <shared:campaign>
// </shared:campaign>

const body = $('Config').first().json.body;
const now = nowInfo($now);
if (!isPlainObject(body)) return [{ json: reply(422, { errors: ['Request body must be a JSON object'] }, '', false) }];
const requestId = typeof body.requestId === 'string' ? body.requestId : '';
const seen = dedupeGet($getWorkflowStaticData('global'), requestId, now.ms);
if (seen) return [{ json: Object.assign(reply(seen.status, seen.body, requestId, false), { deduplicated: true }) }];

const errors = actorErrors(body);
const action = body.action;
const campaign = str(body.campaign).trim();
const sendOn = str(body.sendOn).trim();
if (['create', 'send', 'cancel'].indexOf(action) === -1) errors.push('action must be create, send or cancel');
if (!campaign) errors.push('The campaign needs a name');
if (campaign.length > 120) errors.push('The campaign name is longer than 120 characters');
if (action !== 'cancel') {
  const due = sendOnMs(sendOn);
  if (due === null) errors.push('Send On must be empty, yyyy-MM-dd or yyyy-MM-dd HH:mm');
  else if (sendOn && now.ms - due > CAMPAIGN_MAX_OVERDUE_MS) errors.push('Send On is more than two days in the past');
}

const rows = [];
if (action === 'create') {
  const given = Array.isArray(body.rows) ? body.rows : [];
  if (!given.length) errors.push('There are no recipients');
  if (given.length > CAMPAIGN_MAX_RECIPIENTS) errors.push('A campaign can have at most ' + CAMPAIGN_MAX_RECIPIENTS + ' recipients');
  const emails = new Set();
  for (const r of given.slice(0, CAMPAIGN_MAX_RECIPIENTS)) {
    const email = str(r && r.Email).trim().toLowerCase();
    if (!isEmail(email)) errors.push('"' + email + '" is not a valid email address');
    else if (emails.has(email)) errors.push(email + ' is in the list twice');
    emails.add(email);
    if (!str(r && r.Subject).trim() || !str(r && r.Body).trim()) errors.push('Subject or text is empty for ' + email);
    rows.push({
      Name: str(r && r.Name).trim(), Email: email, Company: str(r && r.Company).trim(), 'Lead ID': str(r && r['Lead ID']).trim(),
      Language: str(r && r.Language).trim().toLowerCase() === 'en' ? 'EN' : 'TR', Subject: str(r && r.Subject).trim(), Body: str(r && r.Body),
    });
  }
}
if (errors.length) return [{ json: reply(422, { errors: errors.slice(0, 20) }, requestId) }];
return [{ json: { respond: false, req: { action, campaign, sendOn, draft: body.draft === true, rows, requestId, actor: str(body.actor).trim() } } }];
