"use client";

import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { CampaignRow, CampaignWriteRequest } from "@/lib/types";
import { groupCampaigns, rowState, type Campaign, type CampaignState } from "@/lib/campaigns";
import { CAMPAIGNS_KEY, newRequestId, postJson, useCampaigns } from "@/components/api";
import { fmtDateTimeIst } from "@/components/derive";
import { useFeedback } from "@/components/feedback";
import { Badge, Button, Card, Dialog, Empty, Notice, PageHeader, Spinner, type Tone } from "@/components/ui";
import { CampaignComposer } from "./CampaignComposer";
import { SendTime, sendOnValue } from "./SendTime";

const T = {
  title: "Campaigns",
  subtitle: "One-off emails such as a webinar invite. They go out without approval and never change lead stages or follow-ups.",
  create: "New campaign",
  loading: "Loading campaigns…",
  failed: "The Campaigns tab could not be loaded: ",
  empty: "No campaigns yet.",
  recipients: (n: number) => (n === 1 ? "1 recipient" : `${n} recipients`),
  starts: (t: string) => `Starts ${t}`,
  asap: "Going out now, one email every 3 minutes",
  details: "Show recipients",
  hide: "Hide recipients",
  send: "Send or reschedule",
  sendTitle: (n: string) => `Send "${n}"`,
  sendBody: (n: number) => `${n === 1 ? "1 email has" : `${n} emails have`} not been sent yet. Choose when to send ${n === 1 ? "it" : "them"}.`,
  confirmSend: (n: number) => (n === 1 ? "Send 1 email" : `Send ${n} emails`),
  cancel: "Stop",
  cancelTitle: (n: string) => `Stop "${n}"?`,
  cancelBody: (n: number) => `${n === 1 ? "1 email that has" : `${n} emails that have`} not been sent yet will be cancelled. Emails already sent stay sent.`,
  keep: "Keep it",
  stopped: "Stopped. The remaining emails will not be sent.",
  started: "Saved. The emails will go out at the chosen time.",
  stuck: "An email marked Sending for more than a few minutes may or may not have been sent. It is never sent again by itself; check the mailbox.",
  cols: { name: "Name", email: "Email", company: "Company", status: "Status", at: "Sent at" },
  subject: "Subject",
};

const STATE: Record<CampaignState, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  waiting: { label: "Waiting", tone: "accent" },
  sending: { label: "Sending", tone: "accent" },
  sent: { label: "Sent", tone: "ok" },
  skipped: { label: "Skipped", tone: "warn" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  test: { label: "Test", tone: "neutral" },
};
const ORDER: CampaignState[] = ["sent", "sending", "waiting", "draft", "failed", "skipped", "cancelled"];

function RowsTable({ rows }: { rows: CampaignRow[] }) {
  return (
    <div className="overflow-x-auto border-t border-line">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead className="bg-surface-2 text-left text-xs text-muted">
          <tr>
            {Object.values(T.cols).map((c) => (
              <th key={c} scope="col" className="px-3 py-2 font-medium">{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const st = rowState(r);
            const detail = /^(skipped|failed):\s*(.+)$/i.exec(r.Status)?.[2];
            return (
              <tr key={r["Row ID"]} className="border-t border-line align-top">
                <td className="px-3 py-2">{r.Name}</td>
                <td className="px-3 py-2 break-all">{r.Email}</td>
                <td className="px-3 py-2">{r.Company}</td>
                <td className="px-3 py-2">
                  <Badge tone={STATE[st].tone}>{STATE[st].label}</Badge>
                  {detail ? <span className="ml-2 text-xs text-muted">{detail}</span> : null}
                </td>
                <td className="px-3 py-2 whitespace-nowrap text-muted">{r["Sent At"] ? fmtDateTimeIst(r["Sent At"]) : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function CampaignsView() {
  const q = useCampaigns();
  const qc = useQueryClient();
  const fb = useFeedback();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: "send" | "cancel"; campaign: Campaign } | null>(null);
  const [when, setWhen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const campaigns = useMemo(() => groupCampaigns(q.data?.rows ?? []), [q.data]);

  if (creating) {
    return (
      <CampaignComposer
        names={campaigns.map((c) => c.name)}
        onClose={(saved) => {
          setCreating(false);
          if (saved) {
            setOpen(saved);
            void qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY });
          }
        }}
      />
    );
  }

  const unsent = (c: Campaign) => c.counts.waiting + c.counts.draft;
  const sendable = (c: Campaign) => unsent(c) + c.counts.failed;

  const submit = async () => {
    if (!dialog) return;
    setBusy(true);
    try {
      const base = { campaign: dialog.campaign.name, requestId: newRequestId() };
      const req: CampaignWriteRequest = dialog.kind === "send" ? { action: "send", sendOn: sendOnValue(when), ...base } : { action: "cancel", ...base };
      const res = await postJson("/api/campaigns", req);
      if (fb.handle(res, { success: dialog.kind === "send" ? T.started : T.stopped })) setDialog(null);
      void qc.invalidateQueries({ queryKey: CAMPAIGNS_KEY });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title={T.title} subtitle={T.subtitle} actions={<Button variant="primary" onClick={() => setCreating(true)}>{T.create}</Button>} />
      {q.isError ? <Notice tone="danger">{T.failed}{q.error.message}</Notice> : null}
      {!q.data && !q.isError ? <div className="flex items-center gap-2 text-muted"><Spinner /> {T.loading}</div> : null}
      {q.data && !campaigns.length ? <Empty>{T.empty}</Empty> : null}
      {campaigns.map((c) => (
        <Card key={c.name}>
          <div className="flex flex-wrap items-start justify-between gap-3 p-4">
            <div className="min-w-0 space-y-1.5">
              <h2 className="font-semibold break-words">{c.name}</h2>
              <p className="text-sm text-muted break-words">{T.subject}: {c.rows[0]?.Subject}</p>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                <span>{T.recipients(c.rows.length)}</span>
                {ORDER.filter((s) => c.counts[s]).map((s) => (
                  <Badge key={s} tone={STATE[s].tone}>{c.counts[s]} {STATE[s].label.toLowerCase()}</Badge>
                ))}
              </div>
              {c.counts.waiting ? <p className="text-xs text-muted">{c.sendOn ? T.starts(c.sendOn.length === 10 ? `${c.sendOn} 09:00` : c.sendOn) : T.asap}</p> : null}
              {c.counts.sending ? <p className="text-xs text-muted">{T.stuck}</p> : null}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" aria-expanded={open === c.name} onClick={() => setOpen(open === c.name ? null : c.name)}>{open === c.name ? T.hide : T.details}</Button>
              {sendable(c) ? <Button size="sm" onClick={() => { setWhen(null); setDialog({ kind: "send", campaign: c }); }}>{T.send}</Button> : null}
              {unsent(c) ? <Button size="sm" variant="danger" onClick={() => setDialog({ kind: "cancel", campaign: c })}>{T.cancel}</Button> : null}
            </div>
          </div>
          {open === c.name ? <RowsTable rows={c.rows} /> : null}
        </Card>
      ))}
      <Dialog
        open={!!dialog}
        onClose={() => setDialog(null)}
        title={dialog ? (dialog.kind === "send" ? T.sendTitle(dialog.campaign.name) : T.cancelTitle(dialog.campaign.name)) : ""}
        footer={
          dialog ? (
            <>
              <Button onClick={() => setDialog(null)}>{T.keep}</Button>
              <Button variant={dialog.kind === "send" ? "primary" : "danger"} busy={busy} disabled={dialog.kind === "send" && when === ""} onClick={() => void submit()}>
                {dialog.kind === "send" ? T.confirmSend(sendable(dialog.campaign)) : T.cancel}
              </Button>
            </>
          ) : null
        }
      >
        {dialog?.kind === "send" ? (
          <div className="space-y-3">
            <p>{T.sendBody(sendable(dialog.campaign))}</p>
            <SendTime value={when} onChange={setWhen} count={sendable(dialog.campaign)} />
          </div>
        ) : null}
        {dialog?.kind === "cancel" ? <p>{T.cancelBody(unsent(dialog.campaign))}</p> : null}
      </Dialog>
    </div>
  );
}
