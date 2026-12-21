import { describe, it, expect } from 'vitest';
import { runNode, fakeNow } from './harness.js';

const actor = { actor: 'approver@example.com', actorRole: 'approver', requestId: 'req-camp-0001' };
const row = (over = {}) => Object.assign({
  'Row ID': 'C001-01', Campaign: 'Webinar', Name: 'Ayşe Kara', Email: 'ayse@example.com', Company: 'Example', 'Lead ID': '', Language: 'TR',
  Subject: 'Davet', Body: 'Merhaba,\n\nMetin.\n\nSaygılarımla,', 'Send On': '', Status: 'Ready', 'Sent At': '', 'Message ID': '', Note: '',
}, over);
const now = fakeNow('2026-12-22T12:00:00');

async function action(body, tab = []) {
  const [v] = await runNode('campaigns/validate', { nodes: { Config: [{ route: 'campaign', body: { ...actor, ...body } }] }, now });
  if (v.respond) return v;
  const [p] = await runNode('campaigns/plan', { nodes: { 'Validate Request': [v], 'Read Campaigns': tab.length ? tab : [{}] }, now });
  return p;
}

describe('DB - Campaigns', () => {
  it('lists rows, and answers 503 when the sheet read failed', async () => {
    const [ok] = await runNode('campaigns/build-list', { nodes: { 'Read Campaigns': [row({ row_number: 2 }), { row_number: 3, Campaign: 'no id' }] } });
    expect(ok.body.rows).toHaveLength(1);
    const [bad] = await runNode('campaigns/build-list', { nodes: { 'Read Campaigns': [{}] }, nodeErrors: { 'Read Campaigns': 'Quota exceeded' } });
    expect(bad).toMatchObject({ status: 503, body: { sheetsBusy: true } });
  });
});

describe('DB - Campaign action', () => {
  const recipients = [{ Name: 'A', Email: 'A@Example.com', Language: 'en', Subject: 's', Body: 'b' }, { Email: 'b@example.com', Language: 'TR', Subject: 's', Body: 'b' }];

  it('creates rows with the next row numbers and exactly the sheet columns', async () => {
    const p = await action({ action: 'create', campaign: 'New', sendOn: '2026-12-23 10:30', rows: recipients }, [row(), row({ 'Row ID': 'C007-03', Campaign: 'Old' })]);
    expect(p.next).toBe('append');
    expect(p.rows.map(r => r['Row ID'])).toEqual(['C008-01', 'C008-02']);
    expect(p.rows[0]).toMatchObject({ Email: 'a@example.com', Language: 'EN', Status: 'Ready', 'Send On': '2026-12-23 10:30', 'Sent At': '' });
    expect(Object.keys(p.rows[0]).sort()).toEqual(Object.keys(row()).sort());
    expect((await action({ action: 'create', campaign: 'New', draft: true, rows: recipients })).rows[0].Status).toBe('Draft');
  });

  it('refuses a used name, bad rows, duplicates and bad times', async () => {
    expect(await action({ action: 'create', campaign: ' webinar ', rows: recipients }, [row()])).toMatchObject({ status: 422, next: 'respond' });
    expect((await action({ action: 'create', campaign: 'N', rows: [recipients[0], recipients[0], { Email: 'x', Subject: 's', Body: 'b' }] })).body.errors).toHaveLength(2);
    expect((await action({ action: 'create', campaign: 'N', sendOn: '2026-02-30', rows: recipients })).status).toBe(422);
    expect((await action({ action: 'create', campaign: 'N', sendOn: '2026-12-01 10:00', rows: recipients })).status).toBe(422);
  });

  it('send and cancel change only rows that were not sent', async () => {
    const tab = [row(), row({ 'Row ID': 'C001-02', Status: 'Sent', 'Sent At': 'x' }), row({ 'Row ID': 'C001-03', Status: 'Draft' }), row({ 'Row ID': 'C001-04', Status: 'Failed: x' }),
      row({ 'Row ID': 'C001-05', Status: 'Sending' }), row({ 'Row ID': 'C001-06', Status: 'Skipped: x' }), row({ 'Row ID': 'C002-01', Campaign: 'Other' })];
    const send = await action({ action: 'send', campaign: 'Webinar', sendOn: '2026-12-24 09:00' }, tab);
    expect(send.rows).toEqual(['C001-01', 'C001-03', 'C001-04'].map(id => ({ 'Row ID': id, Status: 'Ready', 'Send On': '2026-12-24 09:00' })));
    expect(send.result).toHaveLength(6);
    const cancel = await action({ action: 'cancel', campaign: 'Webinar' }, tab);
    expect(cancel.rows.map(r => r['Row ID'])).toEqual(['C001-01', 'C001-03']);
    expect((await action({ action: 'cancel', campaign: 'Webinar' }, [tab[1]])).status).toBe(422);
    expect((await action({ action: 'send', campaign: 'Nope' }, tab)).status).toBe(422);
  });
});

describe('Campaign emails', () => {
  const settings = { 'Sender Name': 'Deniz Aydın', 'SMTP From': 'x@example.com', 'Opt-out TR': 'ret', 'Opt-out EN': 'unsubscribe', 'Test Email': '' };
  async function run(tab, { s = settings, suppression = [{}], manual = false } = {}) {
    const nodes = { 'Read Campaigns': tab, 'Read Settings': [s], 'Read Suppression': suppression };
    if (manual) nodes['Manual test (Status = Test)'] = [{}];
    const due = await runNode('campaigns/any-due', { nodes, now });
    if (!due.length) return [];
    return runNode('campaigns/prepare', { nodes: { ...nodes, 'Anything due?': due }, now });
  }

  it('stops when nothing is due', async () => {
    expect(await run([row({ 'Send On': '2026-12-22 12:01' }), row({ 'Send On': '2026-12-23' }), row({ Status: 'Draft' }), row({ Status: 'Cancelled' }), row({ 'Sent At': 'x' }), row({ Status: 'Test' })])).toEqual([]);
  });

  it('sends one row per run, with signature and opt-out by language', async () => {
    const out = await run([row({ 'Send On': '2026-12-22', Language: 'EN' }), row({ 'Row ID': 'C001-02', Email: 'b@example.com' })]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ rowId: 'C001-01', skip: '', to: 'ayse@example.com', mode: 'Ready' });
    expect(out[0].text).toMatch(/Saygılarımla,\n\nDeniz Aydın\n\nunsubscribe$/);
  });

  it('skips suppressed, repeated and long overdue rows and still sends the next good one', async () => {
    const out = await run([
      row({ Email: 'x@blocked.example.org' }), row({ 'Row ID': 'C001-02', Status: 'Sending', Email: 'd@example.com' }), row({ 'Row ID': 'C001-03', Email: 'D@example.com' }),
      row({ 'Row ID': 'C001-04', 'Send On': '2026-12-19 10:00', Email: 'o@example.com' }), row({ 'Row ID': 'C001-05', Email: 'ok@example.com' }),
    ], { suppression: [{ Email: '', Domain: 'example.org' }] });
    expect(out.map(o => [o.rowId, o.skip.slice(0, 26)])).toEqual([
      ['C001-01', 'Skipped: on suppression li'], ['C001-03', 'Skipped: already sent in t'], ['C001-04', 'Skipped: send time passed '], ['C001-05', '']]);
  });

  it('test mode redirects, a manual run takes only Test rows, unreadable Settings stop the run', async () => {
    expect((await run([row()], { s: { ...settings, 'Test Email': 'test@example.com' } }))[0].to).toBe('test@example.com');
    const t = await run([row(), row({ 'Row ID': 'T-1', Status: 'Test' }), row({ 'Row ID': 'T-2', Status: 'Test' })], { manual: true });
    expect(t.map(o => o.rowId)).toEqual(['T-1', 'T-2']);
    await expect(run([row()], { s: {} })).rejects.toThrow(/nothing was sent/);
  });
});
