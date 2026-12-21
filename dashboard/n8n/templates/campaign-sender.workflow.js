import { workflow, node, trigger, sticky, ifElse, expr } from '@n8n/workflow-sdk';

const sheetsCredentials = { googleSheetsOAuth2Api: { id: 'sFrPcvpn5K1JgYYK', name: 'Google Sheets account' } };
const documentRef = { __rl: true, mode: 'id', value: '10jERabFE3D8G1W_53Y11V2ad7vc8Af1kgXCjya5jIjM' };
const readFormatting = { outputFormatting: { values: { general: 'FORMATTED_VALUE', date: 'FORMATTED_STRING' } } };

const everyThreeMinutes = trigger({
  type: 'n8n-nodes-base.scheduleTrigger',
  version: 1.3,
  config: { name: 'Every 3 minutes', parameters: { rule: { interval: [{ field: 'cronExpression', expression: '*/3 * * * *' }] } } },
  output: [{}],
});

const manualTest = trigger({
  type: 'n8n-nodes-base.manualTrigger',
  version: 1,
  config: { name: 'Manual test (Status = Test)' },
  output: [{}],
});

const readCampaigns = node({
  type: 'n8n-nodes-base.googleSheets',
  version: 4.7,
  config: {
    name: 'Read Campaigns',
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 5000,
    executeOnce: true,
    parameters: { resource: 'sheet', operation: 'read', documentId: documentRef, sheetName: { __rl: true, mode: 'name', value: 'Campaigns' }, options: readFormatting },
    credentials: sheetsCredentials,
  },
  output: [{ row_number: 2, 'Row ID': 'C001-01', Campaign: 'Example webinar', Email: 'someone@example.org', Status: 'Ready' }],
});

const anyDue = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Anything due?',
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: '__CODE__(campaigns/any-due)' },
  },
  output: [{ manual: false, rowIds: ['C001-01'] }],
});

const readSettings = node({
  type: 'n8n-nodes-base.googleSheets',
  version: 4.7,
  config: {
    name: 'Read Settings',
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 5000,
    executeOnce: true,
    alwaysOutputData: true,
    parameters: { resource: 'sheet', operation: 'read', documentId: documentRef, sheetName: { __rl: true, mode: 'name', value: 'Settings' }, options: readFormatting },
    credentials: sheetsCredentials,
  },
  output: [{ row_number: 2, 'Sender Name': 'Example Sender' }],
});

const readSuppression = node({
  type: 'n8n-nodes-base.googleSheets',
  version: 4.7,
  config: {
    name: 'Read Suppression',
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 5000,
    executeOnce: true,
    alwaysOutputData: true,
    parameters: { resource: 'sheet', operation: 'read', documentId: documentRef, sheetName: { __rl: true, mode: 'name', value: 'Suppression' }, options: readFormatting },
    credentials: sheetsCredentials,
  },
  output: [{ row_number: 2, Email: 'blocked@example.org' }],
});

const prepare = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Prepare emails',
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: '__CODE__(campaigns/prepare)' },
  },
  output: [{ rowId: 'C001-01', skip: '', mode: 'Ready', to: 'someone@example.org', from: 'x@example.org', subject: 'Example', text: 'Example', html: '<p>Example</p>' }],
});

const okToSend = ifElse({
  version: 2.2,
  config: {
    name: 'OK to send?',
    parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ id: 'no-skip', leftValue: expr('{{ $json.skip }}'), rightValue: '', operator: { type: 'string', operation: 'empty', singleValue: true } }], combinator: 'and' }, options: {} },
  },
});

const markSending = node({
  type: 'n8n-nodes-base.googleSheets',
  version: 4.7,
  config: {
    name: 'Mark Sending',
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 5000,
    parameters: {
      resource: 'sheet',
      operation: 'update',
      documentId: documentRef,
      sheetName: { __rl: true, mode: 'name', value: 'Campaigns' },
      columns: {
        mappingMode: 'defineBelow',
        matchingColumns: ['Row ID'],
        value: {
          'Row ID': expr('{{ $json.rowId }}'),
          'Status': 'Sending',
        },
        schema: [
          { id: 'Row ID', displayName: 'Row ID', required: false, defaultMatch: true, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'Status', displayName: 'Status', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
        ],
      },
      options: { cellFormat: 'RAW' },
    },
    credentials: sheetsCredentials,
  },
  output: [{ 'Row ID': 'C001-01' }],
});

const toSend = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'To send',
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: '__CODE__(campaigns/to-send)' },
  },
  output: [{ rowId: 'C001-01', mode: 'Ready', to: 'someone@example.org', from: 'x@example.org', subject: 'Example', text: 'Example', html: '<p>Example</p>' }],
});

const sendEmail = node({
  type: 'n8n-nodes-base.emailSend',
  version: 2.1,
  config: {
    name: 'Send Email (SMTP)',
    onError: 'continueErrorOutput',
    parameters: {
      emailFormat: 'both',
      fromEmail: expr('{{ $json.from }}'),
      toEmail: expr('{{ $json.to }}'),
      subject: expr('{{ $json.subject }}'),
      text: expr('{{ $json.text }}'),
      html: expr('{{ $json.html }}'),
      options: { appendAttribution: false },
    },
    credentials: { smtp: { id: 'LuENvomJwHfxokPq', name: 'SMTP account' } },
  },
  output: [{ messageId: '<example@example.org>' }],
});

const markSent = node({
  type: 'n8n-nodes-base.googleSheets',
  version: 4.7,
  config: {
    name: 'Mark Sent',
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 5000,
    parameters: {
      resource: 'sheet',
      operation: 'update',
      documentId: documentRef,
      sheetName: { __rl: true, mode: 'name', value: 'Campaigns' },
      columns: {
        mappingMode: 'defineBelow',
        matchingColumns: ['Row ID'],
        value: {
          'Row ID': expr("{{ $('To send').item.json.rowId }}"),
          'Status': expr("{{ $('To send').item.json.mode === 'Test' ? 'Test sent' : 'Sent' }}"),
          'Sent At': expr("{{ $now.setZone('Europe/Istanbul').toISO() }}"),
          'Message ID': expr("{{ $json.messageId || '' }}"),
        },
        schema: [
          { id: 'Row ID', displayName: 'Row ID', required: false, defaultMatch: true, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'Status', displayName: 'Status', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
          { id: 'Sent At', displayName: 'Sent At', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
          { id: 'Message ID', displayName: 'Message ID', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
        ],
      },
      options: { cellFormat: 'RAW' },
    },
    credentials: sheetsCredentials,
  },
  output: [{ 'Row ID': 'C001-01' }],
});

const markFailed = node({
  type: 'n8n-nodes-base.googleSheets',
  version: 4.7,
  config: {
    name: 'Mark Failed',
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 5000,
    parameters: {
      resource: 'sheet',
      operation: 'update',
      documentId: documentRef,
      sheetName: { __rl: true, mode: 'name', value: 'Campaigns' },
      columns: {
        mappingMode: 'defineBelow',
        matchingColumns: ['Row ID'],
        value: {
          'Row ID': expr("{{ $('To send').item.json.rowId }}"),
          'Status': expr("{{ 'Failed: ' + String($json.error?.message ?? $json.error ?? 'the mail server refused it').slice(0, 200) }}"),
        },
        schema: [
          { id: 'Row ID', displayName: 'Row ID', required: false, defaultMatch: true, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'Status', displayName: 'Status', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
        ],
      },
      options: { cellFormat: 'RAW' },
    },
    credentials: sheetsCredentials,
  },
  output: [{ 'Row ID': 'C001-01' }],
});

const markSkipped = node({
  type: 'n8n-nodes-base.googleSheets',
  version: 4.7,
  config: {
    name: 'Mark Skipped',
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 5000,
    parameters: {
      resource: 'sheet',
      operation: 'update',
      documentId: documentRef,
      sheetName: { __rl: true, mode: 'name', value: 'Campaigns' },
      columns: {
        mappingMode: 'defineBelow',
        matchingColumns: ['Row ID'],
        value: {
          'Row ID': expr('{{ $json.rowId }}'),
          'Status': expr('{{ $json.skip }}'),
        },
        schema: [
          { id: 'Row ID', displayName: 'Row ID', required: false, defaultMatch: true, display: true, type: 'string', canBeUsedToMatch: true },
          { id: 'Status', displayName: 'Status', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
        ],
      },
      options: { cellFormat: 'RAW' },
    },
    credentials: sheetsCredentials,
  },
  output: [{ 'Row ID': 'C001-01' }],
});

const note = sticky(
  '## Campaign emails (one-off mails, e.g. webinar invites)\nSeparate from WF0-WF7. Reads the **Campaigns** tab of the leads sheet; rows come from the dashboard page Campaigns, its MCP tools, or by hand.\n\n- Every 3 minutes: sends ONE row with Status = Ready whose Send On has come (empty = now, date only = 09:00, or yyyy-MM-dd HH:mm, Istanbul time; any day). No approval step: Ready is the go.\n- Status goes Ready > Sending > Sent, "Failed: ..." or "Skipped: ...". A row left on Sending is never sent again by itself: check the mailbox first.\n- Manual run: sends only rows with Status = Test (use your own address).\n- Body = greeting + text + sign-off. Signature and opt-out line (Language TR/EN) are added from Settings.\n- Skips suppressed addresses and anyone already sent in the same campaign. Test Email in Settings redirects everything.\n- Does not touch the Leads tab. Source: dashboard/n8n in the repo.',
  [everyThreeMinutes, manualTest, readCampaigns],
  { color: 4 },
);

export default workflow('campaign-emails', 'Campaign emails (one-off mails)', { settings: { timezone: 'Europe/Istanbul', executionOrder: 'v1' } })
  .add(everyThreeMinutes)
  .to(readCampaigns)
  .add(manualTest)
  .to(readCampaigns)
  .add(readCampaigns)
  .to(anyDue)
  .to(readSettings)
  .to(readSuppression)
  .to(prepare)
  .to(okToSend
    .onTrue(markSending.to(toSend.to(sendEmail.to(markSent))))
    .onFalse(markSkipped))
  .add(sendEmail.onError(markFailed))
  .add(note);
