import { workflow, node, trigger, sticky, newCredential, expr } from '@n8n/workflow-sdk';

const sheetsCredentials = { googleSheetsOAuth2Api: { id: 'sFrPcvpn5K1JgYYK', name: 'Google Sheets account' } };
const documentRef = { __rl: true, mode: 'id', value: expr("{{ $('Config').first().json.documentId }}") };
const readFormatting = { outputFormatting: { values: { general: 'FORMATTED_VALUE', date: 'FORMATTED_STRING' } } };

const webhookCampaigns = trigger({
  type: 'n8n-nodes-base.webhook',
  version: 2.1,
  config: {
    name: 'Webhook Campaigns',
    parameters: { httpMethod: 'POST', path: 'dash/campaigns', authentication: 'headerAuth', responseMode: 'responseNode', options: {} },
    credentials: { httpHeaderAuth: newCredential('Dashboard key') },
  },
  output: [{ body: {}, webhookUrl: 'http://n8n:5678/webhook/dash/campaigns' }],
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
  output: [{ documentId: '10jERabFE3D8G1W_53Y11V2ad7vc8Af1kgXCjya5jIjM', route: 'campaigns', body: {} }],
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

const buildList = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Build List',
    onError: 'continueErrorOutput',
    parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: '__CODE__(campaigns/build-list)' },
  },
  output: [{ respond: true, status: 200, body: { ok: true, rows: [] }, requestId: '', store: false }],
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
  '## DB - Campaigns\nPOST /webhook/dash/campaigns (Header Auth): every row of the Campaigns tab, for the dashboard page Campaigns. Read-only. Source: dashboard/n8n in the repo.',
  [webhookCampaigns, config],
  { color: 4 },
);

export default workflow('db-campaigns', 'DB - Campaigns', { settings: { timezone: 'Europe/Istanbul', executionOrder: 'v1' } })
  .add(webhookCampaigns)
  .to(config)
  .to(readCampaigns)
  .to(buildList)
  .to(respond)
  .add(readCampaigns.onError(respondError))
  .add(buildList.onError(respondError))
  .add(note);
