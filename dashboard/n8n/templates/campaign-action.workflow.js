import { workflow, node, trigger, sticky, newCredential, ifElse, switchCase, expr } from '@n8n/workflow-sdk';

const sheetsCredentials = { googleSheetsOAuth2Api: { id: 'sFrPcvpn5K1JgYYK', name: 'Google Sheets account' } };
const documentRef = { __rl: true, mode: 'id', value: expr("{{ $('Config').first().json.documentId }}") };
const readFormatting = { outputFormatting: { values: { general: 'FORMATTED_VALUE', date: 'FORMATTED_STRING' } } };
const respondCondition = { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ id: 'respond-now', leftValue: expr('{{ $json.respond }}'), rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' };

const webhookCampaign = trigger({
  type: 'n8n-nodes-base.webhook',
  version: 2.1,
  config: {
    name: 'Webhook Campaign',
    parameters: { httpMethod: 'POST', path: 'dash/campaign', authentication: 'headerAuth', responseMode: 'responseNode', options: {} },
    credentials: { httpHeaderAuth: newCredential('Dashboard key') },
  },
  output: [{ body: { action: 'cancel', campaign: 'Example webinar', requestId: 'req-00000001', actor: 'approver@example.com', actorRole: 'approver' }, webhookUrl: 'http://n8n:5678/webhook/dash/campaign' }],
});

const config = node({
  type: 'n8n-nodes-base.set',
  version: 3.4,
  config: {
    name: 'Config',
    parameters: {
      mode: 'manual',
      includeOtherFields: false,
      assignments: {
        assignments: [
          { id: 'cfg-document', name: 'documentId', value: '10jERabFE3D8G1W_53Y11V2ad7vc8Af1kgXCjya5jIjM', type: 'string' },
          { id: 'cfg-route', name: 'route', value: expr('{{ String($json.webhookUrl || "").replace(/\\/+$/, "").split("/").pop() }}'), type: 'string' },
          { id: 'cfg-body', name: 'body', value: expr('{{ $json.body }}'), type: 'object' },
        ],
      },
      options: {},
    },
  },
  output: [{ documentId: '10jERabFE3D8G1W_53Y11V2ad7vc8Af1kgXCjya5jIjM', route: 'campaign', body: {} }],
});

const validateRequest = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Validate Request',
    onError: 'continueErrorOutput',
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: '__CODE__(campaigns/validate)' },
  },
  output: [{ respond: false, status: 200, body: {}, req: { action: 'cancel', campaign: 'Example webinar', requestId: 'req-00000001' } }],
});

const respondNow = ifElse({
  version: 2.2,
  config: { name: 'Respond Now?', parameters: { conditions: respondCondition, options: {} } },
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
    alwaysOutputData: true,
    onError: 'continueErrorOutput',
    parameters: { resource: 'sheet', operation: 'read', documentId: documentRef, sheetName: { __rl: true, mode: 'name', value: 'Campaigns' }, options: readFormatting },
    credentials: sheetsCredentials,
  },
  output: [{ row_number: 2, 'Row ID': 'C001-01', Campaign: 'Example webinar', Email: 'someone@example.org', Status: 'Ready' }],
});

const planCampaign = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Plan Campaign',
    onError: 'continueErrorOutput',
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: '__CODE__(campaigns/plan)' },
  },
  output: [{ respond: false, next: 'update', status: 200, body: {}, requestId: 'req-00000001', rows: [], result: [], log: {} }],
});

const campaignStep = switchCase({
  version: 3.2,
  config: {
    name: 'Campaign Step',
    parameters: {
      rules: {
        values: [
          { outputKey: 'respond', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ id: 'next-respond', leftValue: expr('{{ $json.next }}'), rightValue: 'respond', operator: { type: 'string', operation: 'equals' } }], combinator: 'and' } },
          { outputKey: 'append', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ id: 'next-append', leftValue: expr('{{ $json.next }}'), rightValue: 'append', operator: { type: 'string', operation: 'equals' } }], combinator: 'and' } },
          { outputKey: 'update', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ id: 'next-update', leftValue: expr('{{ $json.next }}'), rightValue: 'update', operator: { type: 'string', operation: 'equals' } }], combinator: 'and' } },
        ],
      },
      options: { fallbackOutput: 'extra', renameFallbackOutput: 'Unexpected' },
    },
  },
});

const newRows = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'New Rows',
    onError: 'continueErrorOutput',
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: '__CODE__(campaigns/rows)' },
  },
  output: [{ 'Row ID': 'C002-01', Status: 'Ready' }],
});

const changedRows = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Changed Rows',
    onError: 'continueErrorOutput',
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: '__CODE__(campaigns/rows)' },
  },
  output: [{ 'Row ID': 'C001-01', Status: 'Cancelled' }],
});

const appendRows = node({
  type: 'n8n-nodes-base.googleSheets',
  version: 4.7,
  config: {
    name: 'Append Campaign Rows',
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 5000,
    onError: 'continueErrorOutput',
    parameters: {
      resource: 'sheet',
      operation: 'append',
      documentId: documentRef,
      sheetName: { __rl: true, mode: 'name', value: 'Campaigns' },
      columns: {
        mappingMode: 'autoMapInputData',
        value: {},
        matchingColumns: [],
        schema: [{ id: 'Row ID', displayName: 'Row ID', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true, removed: false }],
      },
      options: { cellFormat: 'RAW', handlingExtraData: 'error' },
    },
    credentials: sheetsCredentials,
  },
  output: [{ 'Row ID': 'C001-01', Status: 'Ready' }],
});

const updateRows = node({
  type: 'n8n-nodes-base.googleSheets',
  version: 4.7,
  config: {
    name: 'Update Campaign Rows',
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 5000,
    onError: 'continueErrorOutput',
    parameters: {
      resource: 'sheet',
      operation: 'update',
      documentId: documentRef,
      sheetName: { __rl: true, mode: 'name', value: 'Campaigns' },
      columns: {
        mappingMode: 'autoMapInputData',
        value: {},
        matchingColumns: ['Row ID'],
        schema: [{ id: 'Row ID', displayName: 'Row ID', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: true, removed: false }],
      },
      options: { cellFormat: 'RAW', handlingExtraData: 'error' },
    },
    credentials: sheetsCredentials,
  },
  output: [{ 'Row ID': 'C001-01', Status: 'Ready' }],
});

const logCampaignChange = node({
  type: 'n8n-nodes-base.googleSheets',
  version: 4.7,
  config: {
    name: 'Log Campaign Change',
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 5000,
    executeOnce: true,
    onError: 'continueRegularOutput',
    parameters: {
      resource: 'sheet',
      operation: 'append',
      documentId: documentRef,
      sheetName: { __rl: true, mode: 'name', value: 'Log' },
      columns: {
        mappingMode: 'defineBelow',
        value: {
          Timestamp: expr("{{ $('Plan Campaign').first().json.log.Timestamp }}"),
          Workflow: expr("{{ $('Plan Campaign').first().json.log.Workflow }}"),
          'Lead ID': expr("{{ $('Plan Campaign').first().json.log['Lead ID'] }}"),
          Company: expr("{{ $('Plan Campaign').first().json.log.Company }}"),
          Step: expr("{{ $('Plan Campaign').first().json.log.Step }}"),
          Input: expr("{{ $('Plan Campaign').first().json.log.Input }}"),
          Output: expr("{{ $('Plan Campaign').first().json.log.Output }}"),
          Reason: expr("{{ $('Plan Campaign').first().json.log.Reason }}"),
        },
        schema: [
          { id: 'Timestamp', displayName: 'Timestamp', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
          { id: 'Workflow', displayName: 'Workflow', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
          { id: 'Lead ID', displayName: 'Lead ID', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
          { id: 'Company', displayName: 'Company', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
          { id: 'Step', displayName: 'Step', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
          { id: 'Input', displayName: 'Input', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
          { id: 'Output', displayName: 'Output', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
          { id: 'Reason', displayName: 'Reason', required: false, defaultMatch: false, display: true, type: 'string', canBeUsedToMatch: false },
        ],
      },
      options: { cellFormat: 'RAW' },
    },
    credentials: sheetsCredentials,
  },
  output: [{ Timestamp: '2026-11-14T10:00:00.000+03:00', Workflow: 'Dashboard' }],
});

const campaignResult = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Campaign Result',
    onError: 'continueErrorOutput',
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: '__CODE__(campaigns/result)' },
  },
  output: [{ respond: true, status: 200, body: { ok: true, rows: [] }, requestId: 'req-00000001', store: true }],
});

const finish = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Finish',
    onError: 'continueErrorOutput',
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: '__CODE__(common/finish)' },
  },
  output: [{ status: 200, body: { ok: true } }],
});

const respond = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.5,
  config: {
    name: 'Respond',
    parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.body) }}'), options: { responseCode: expr('{{ $json.status }}') } },
  },
});

const respondError = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.5,
  config: {
    name: 'Respond Error',
    parameters: {
      respondWith: 'json',
      responseBody: expr('{{ JSON.stringify({ error: "n8n: " + String($json.error?.message ?? $json.error ?? $json.message ?? "unexpected error") }) }}'),
      options: { responseCode: 500 },
    },
  },
});

const note = sticky(
  '## DB - Campaign action\nPOST /webhook/dash/campaign (Header Auth): create (append rows as Draft or Ready), send (set the unsent rows Ready, with a Send On), cancel (unsent rows become Cancelled). Never sends an email itself: "Campaign emails (one-off mails)" picks up Ready rows. All writes RAW plus one Log row. Source: dashboard/n8n in the repo.',
  [webhookCampaign, config],
  { color: 4 },
);

export default workflow('db-campaign-action', 'DB - Campaign action', { settings: { timezone: 'Europe/Istanbul', executionOrder: 'v1' } })
  .add(webhookCampaign)
  .to(config)
  .to(validateRequest)
  .to(respondNow
    .onTrue(finish)
    .onFalse(readCampaigns.to(planCampaign.to(campaignStep
      .onCase(0, finish)
      .onCase(1, newRows.to(appendRows.to(logCampaignChange.to(campaignResult.to(finish)))))
      .onCase(2, changedRows.to(updateRows.to(logCampaignChange)))
      .onCase(3, respondError)))))
  .add(finish)
  .to(respond)
  .add(validateRequest.onError(respondError))
  .add(readCampaigns.onError(respondError))
  .add(planCampaign.onError(respondError))
  .add(newRows.onError(respondError))
  .add(changedRows.onError(respondError))
  .add(appendRows.onError(respondError))
  .add(updateRows.onError(respondError))
  .add(campaignResult.onError(respondError))
  .add(finish.onError(respondError))
  .add(note);
