// Campaign emails (one-off mails, "Campaigns" tab): the text rules shared by the dashboard preview, the
// server and the n8n workflows 'DB - Campaign action' and 'Campaign emails (one-off mails)'.
// Self-contained: no imports, so sync-n8n.mjs can paste it into a Code node.

const CAMPAIGN_HEADERS = [
  'Row ID', 'Campaign', 'Name', 'Email', 'Company', 'Lead ID', 'Language',
  'Subject', 'Body', 'Send On', 'Status', 'Sent At', 'Message ID', 'Note',
];
const CAMPAIGN_MAX_RECIPIENTS = 200;
const CAMPAIGN_MAX_OVERDUE_MS = 2 * 24 * 60 * 60 * 1000;

// {name} and {company} -> the recipient's values. An empty value also takes the space before it:
// "Merhaba {name}," without a name becomes "Merhaba,".
function fillCampaign(text, recipient) {
  const r = recipient || {};
  return String(text == null ? '' : text).replace(/([ \t]*)\{\s*(name|company)\s*\}/gi, (_m, space, key) => {
    const value = String(r[key.toLowerCase()] || '').trim();
    return value ? space + value : '';
  });
}

// Placeholders other than {name} and {company}, e.g. a typo such as {isim}.
function unknownPlaceholders(text) {
  return (String(text == null ? '' : text).match(/\{[^{}\n]*\}/g) || []).filter(p => !/^\{\s*(name|company)\s*\}$/i.test(p));
}

// The plain-text email: Body (greeting + text + sign-off) + signature + opt-out line, both from Settings.
function campaignText(body, language, settings) {
  const s = settings || {};
  const signature = [s['Sender Name'], s['Sender Title'], s['Company Legal Name'], ...String(s['Company Address'] || '').split('\n'), s['Company Website']]
    .map(l => String(l || '').trim()).filter(Boolean);
  const en = String(language || '').trim().toLowerCase() === 'en';
  const optOut = String((en ? s['Opt-out EN'] : s['Opt-out TR']) || '').trim();
  return String(body || '').replace(/\r/g, '').trim() + '\n\n' + signature.join('\n') + (optOut ? '\n\n' + optOut : '');
}

// 'Send On' cell -> the moment it is due in ms: '' = at once (0), 'yyyy-MM-dd' = 09:00 that day,
// 'yyyy-MM-dd HH:mm' = that time. Istanbul time (UTC+3 all year). null when it cannot be read.
function sendOnMs(value) {
  const t = String(value == null ? '' : value).trim();
  if (!t) return 0;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(t);
  if (!m) return null;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4] || '9', m[5] || '0'].map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d || h > 23 || mi > 59) return null;
  return Date.UTC(y, mo - 1, d, h - 3, mi);
}

export { CAMPAIGN_HEADERS, CAMPAIGN_MAX_RECIPIENTS, CAMPAIGN_MAX_OVERDUE_MS, fillCampaign, unknownPlaceholders, campaignText, sendOnMs };
