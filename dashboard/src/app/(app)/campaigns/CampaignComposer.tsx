"use client";

import { useMemo, useRef, useState } from "react";
import { campaignText } from "@shared/email";
import {
  campaignEmail, parseRecipients, recipientFromLead, reviewRecipients, sendOnErrors, splitTable, textErrors, tooMany,
} from "@/lib/campaigns";
import type { CampaignLanguage, CampaignRecipient, CampaignTexts, CampaignWriteRequest, LeadRow } from "@/lib/types";
import { readXlsx } from "@/lib/xlsx";
import { newRequestId, postJson, useSnapshot } from "@/components/api";
import { useWriteGuard } from "@/components/actions";
import { HtmlPreview, MailHeader } from "@/components/EmailPreview";
import { useFeedback } from "@/components/feedback";
import { Badge, Button, Card, Field, Notice, PageHeader, Spinner, Tabs, TabPanel, inputClass } from "@/components/ui";
import { SendTime, sendOnValue, type When } from "./SendTime";

const T = {
  title: "New campaign",
  back: "Back to campaigns",
  discard: "Discard this campaign?",
  name: "Campaign name",
  nameHelp: "Only you see this. Nobody gets the same campaign twice.",
  nameUsed: "There is already a campaign with this name.",
  text: "1. Email",
  textHelp: "{name} and {company} are filled in for each person. The signature and the opt-out line are added by themselves, so end with your closing words.",
  langs: { TR: "Turkish", EN: "English" } as Record<CampaignLanguage, string>,
  subject: "Subject",
  body: "Text",
  people: "2. Recipients",
  sources: { leads: "From leads", list: "Paste or upload a list" },
  search: "Search leads",
  searchPh: "Company, contact, email or Lead ID",
  stage: "Stage",
  any: "Any",
  addShown: (n: number) => `Add all ${n} shown`,
  add: "Add",
  added: "Added",
  more: (n: number) => `${n} more. Search to narrow the list.`,
  noLeads: "No leads with an email match.",
  paste: "Paste names and emails, one person per line",
  pastePh: "Ayşe Kara\tayse@example.com\tExample Tekstil",
  pasteHelp: "Copy the cells straight from Excel, or upload an .xlsx or .csv file. Columns can be in any order when the first line has titles such as Name, Email, Company, Language.",
  defaultLang: "Language when the list has none",
  upload: "Upload a file",
  addList: "Add to recipients",
  listResult: (n: number, dup: number) => `${n} added${dup ? `, ${dup} already in the list` : ""}.`,
  listSkipped: (rows: string[]) => `${rows.length} ${rows.length === 1 ? "line has" : "lines have"} no email address: ${rows.slice(0, 5).join(" | ")}${rows.length > 5 ? " …" : ""}`,
  listEmpty: "No email addresses found.",
  cols: { name: "Name", email: "Email", company: "Company", lang: "Language", check: "Check" },
  remove: "Remove",
  removeAll: "Remove everyone",
  willGet: (n: number, out: number) => `${n} will get the email${out ? `, ${out} left out` : ""}.`,
  nobody: "Nobody added yet.",
  ok: "OK",
  leftOut: "Left out",
  neverContacted: (n: number) => `${n} ${n === 1 ? "person has" : "people have"} never been contacted before.`,
  preview: "3. Preview",
  previewEmpty: "Write the email and add recipients to see the preview.",
  previewOf: (i: number, n: number) => `${i} of ${n}`,
  prev: "Previous",
  next: "Next",
  send: "4. Send",
  sendTo: (n: number) => (n === 1 ? "Send to 1 person" : `Send to ${n} people`),
  schedule: (n: number) => (n === 1 ? "Schedule for 1 person" : `Schedule for ${n} people`),
  draft: "Save without sending",
  sent: (n: number, out: number) => `Campaign saved for ${n} ${n === 1 ? "person" : "people"}${out ? `; ${out} left out` : ""}.`,
  loading: "Loading leads…",
};

const MAX_SHOWN = 100;

export function CampaignComposer({ names, onClose }: { names: string[]; onClose: (savedName: string | null) => void }) {
  const snap = useSnapshot();
  const guard = useWriteGuard();
  const fb = useFeedback();
  const [name, setName] = useState("");
  const [lang, setLang] = useState<CampaignLanguage>("TR");
  const [texts, setTexts] = useState<Record<CampaignLanguage, { subject: string; body: string }>>({ TR: { subject: "", body: "" }, EN: { subject: "", body: "" } });
  const [people, setPeople] = useState<CampaignRecipient[]>([]);
  const [source, setSource] = useState<"leads" | "list">("leads");
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("");
  const [pasted, setPasted] = useState("");
  const [listLang, setListLang] = useState<CampaignLanguage>("TR");
  const [listNote, setListNote] = useState<{ tone: "ok" | "warn" | "danger"; lines: string[] } | null>(null);
  const [shown, setShown] = useState(0);
  const [when, setWhen] = useState<When>(null);
  const [busy, setBusy] = useState<"send" | "draft" | null>(null);
  // One id per version of the form: a repeated click (or a retry after a timeout) never creates the campaign twice.
  const request = useRef<{ key: string; id: string }>({ key: "", id: "" });
  const fileRef = useRef<HTMLInputElement>(null);

  const data = snap.data;
  const used = useMemo<CampaignTexts>(
    () => Object.fromEntries((["TR", "EN"] as const).filter((l) => texts[l].subject.trim() || texts[l].body.trim()).map((l) => [l, texts[l]])),
    [texts],
  );
  const reviewed = useMemo(() => (data ? reviewRecipients(people, used, data) : []), [people, used, data]);
  const included = reviewed.filter((r) => !r.excluded.length);
  const inList = useMemo(() => new Set(people.map((p) => p.email)), [people]);

  const withEmail = useMemo(() => (data?.leads ?? []).filter((l) => l.Email.trim()), [data]);
  const stages = useMemo(() => [...new Set(withEmail.map((l) => l.Stage).filter(Boolean))].sort(), [withEmail]);
  const matches = useMemo(() => {
    const n = q.trim().toLowerCase();
    return withEmail.filter((l) => (!stage || l.Stage === stage) && (!n || [l["Lead ID"], l.Company, l["Contact Name"], l.Email].some((v) => v.toLowerCase().includes(n))));
  }, [withEmail, q, stage]);

  if (!data) return <div className="flex items-center gap-2 text-muted">{snap.isError ? null : <><Spinner /> {T.loading}</>}</div>;

  const nameUsed = names.some((n) => n.toLowerCase() === name.trim().toLowerCase());
  const errors = textErrors(used);
  const timeErrors = when === null ? [] : when ? sendOnErrors(sendOnValue(when)) : [];
  const many = tooMany(included.length);
  const ready = !!name.trim() && !nameUsed && !errors.length && included.length > 0 && !many && !guard.disabled;
  const current = included[Math.min(shown, included.length - 1)];
  const mail = current ? campaignEmail(current, used) : null;
  const never = included.filter((r) => r.warnings.includes("never contacted before")).length;

  const addPeople = (list: CampaignRecipient[]) => {
    const have = new Set(inList);
    const fresh = list.filter((r) => !have.has(r.email) && have.add(r.email));
    setPeople((p) => [...p, ...fresh]);
    return { added: fresh.length, dup: list.length - fresh.length };
  };
  const addTable = (table: string[][]) => {
    const { recipients, noEmail } = parseRecipients(table, listLang);
    if (!recipients.length) return setListNote({ tone: "danger", lines: [T.listEmpty] });
    const r = addPeople(recipients);
    setListNote({ tone: noEmail.length ? "warn" : "ok", lines: [T.listResult(r.added, r.dup), ...(noEmail.length ? [T.listSkipped(noEmail)] : [])] });
    setPasted("");
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      addTable(/\.xlsx$/i.test(f.name) ? await readXlsx(await f.arrayBuffer()) : splitTable(await f.text()));
    } catch (e) {
      setListNote({ tone: "danger", lines: [e instanceof Error ? e.message : String(e)] });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const change = (i: number, patch: Partial<CampaignRecipient>) => setPeople((p) => p.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const save = async (draft: boolean) => {
    setBusy(draft ? "draft" : "send");
    try {
      const body = { action: "create" as const, campaign: name.trim(), texts: used, recipients: people, draft, sendOn: draft ? "" : sendOnValue(when) };
      const key = JSON.stringify(body);
      if (request.current.key !== key) request.current = { key, id: newRequestId() };
      const req: CampaignWriteRequest = { ...body, requestId: request.current.id };
      const res = await postJson("/api/campaigns", req);
      const n = Array.isArray(res.body.rows) ? res.body.rows.length : included.length;
      const out = Array.isArray(res.body.excluded) ? res.body.excluded.length : 0;
      if (fb.handle(res, { success: T.sent(n, out) })) onClose(name.trim());
    } finally {
      setBusy(null);
    }
  };
  const back = () => {
    const dirty = name || people.length || Object.keys(used).length;
    if (!dirty || window.confirm(T.discard)) onClose(null);
  };

  return (
    <div className="space-y-4">
      <PageHeader title={T.title} actions={<Button onClick={back}>{T.back}</Button>} />
      <Card className="p-4">
        <Field label={T.name} htmlFor="camp-name" help={T.nameHelp} error={nameUsed ? T.nameUsed : undefined}>
          <input id="camp-name" className={inputClass} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="font-semibold">{T.text}</h2>
          <p className="mt-1 text-xs text-muted">{T.textHelp}</p>
          <Tabs className="mt-2" label={T.text} idBase="camp-lang" value={lang} onChange={setLang} items={(["TR", "EN"] as const).map((l) => ({ key: l, label: T.langs[l] }))} />
          <TabPanel idBase="camp-lang" value={lang} className="mt-3 space-y-3">
            <Field label={T.subject} htmlFor="camp-subject">
              <input id="camp-subject" className={inputClass} maxLength={500} value={texts[lang].subject} onChange={(e) => setTexts({ ...texts, [lang]: { ...texts[lang], subject: e.target.value } })} />
            </Field>
            <Field label={T.body} htmlFor="camp-body">
              <textarea id="camp-body" rows={16} className={inputClass} maxLength={20000} value={texts[lang].body} onChange={(e) => setTexts({ ...texts, [lang]: { ...texts[lang], body: e.target.value } })} />
            </Field>
          </TabPanel>
        </Card>

        <Card className="p-4">
          <h2 className="font-semibold">{T.people}</h2>
          <Tabs className="mt-2" label={T.people} idBase="camp-source" value={source} onChange={setSource} items={[{ key: "leads", label: T.sources.leads }, { key: "list", label: T.sources.list }]} />
          <TabPanel idBase="camp-source" value={source} className="mt-3 space-y-3">
            {source === "leads" ? (
              <>
                <div className="grid gap-2 sm:grid-cols-[1fr_12rem]">
                  <Field label={T.search} htmlFor="camp-q">
                    <input id="camp-q" type="search" className={inputClass} placeholder={T.searchPh} value={q} onChange={(e) => setQ(e.target.value)} />
                  </Field>
                  <Field label={T.stage} htmlFor="camp-stage">
                    <select id="camp-stage" className={inputClass} value={stage} onChange={(e) => setStage(e.target.value)}>
                      <option value="">{T.any}</option>
                      {stages.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </Field>
                </div>
                <LeadPicker leads={matches} inList={inList} onAdd={(ls) => addPeople(ls.map(recipientFromLead))} />
              </>
            ) : (
              <>
                <Field label={T.paste} htmlFor="camp-paste" help={T.pasteHelp}>
                  <textarea id="camp-paste" rows={8} className={inputClass} placeholder={T.pastePh} value={pasted} onChange={(e) => setPasted(e.target.value)} />
                </Field>
                <div className="flex flex-wrap items-end gap-2">
                  <Field label={T.defaultLang} htmlFor="camp-list-lang">
                    <select id="camp-list-lang" className={inputClass} value={listLang} onChange={(e) => setListLang(e.target.value as CampaignLanguage)}>
                      <option value="TR">{T.langs.TR}</option>
                      <option value="EN">{T.langs.EN}</option>
                    </select>
                  </Field>
                  <Button disabled={!pasted.trim()} onClick={() => addTable(splitTable(pasted))}>{T.addList}</Button>
                  <Button onClick={() => fileRef.current?.click()}>{T.upload}</Button>
                  <input ref={fileRef} type="file" accept=".xlsx,.csv,.txt,.tsv" className="sr-only" tabIndex={-1} aria-label={T.upload} onChange={(e) => void onFile(e.target.files?.[0])} />
                </div>
                {listNote ? <Notice tone={listNote.tone}>{listNote.lines.map((l, i) => <p key={i} className="break-words">{l}</p>)}</Notice> : null}
              </>
            )}
          </TabPanel>
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
          <p>{people.length ? T.willGet(included.length, reviewed.length - included.length) : T.nobody}</p>
          {people.length ? <Button size="sm" variant="ghost" onClick={() => setPeople([])}>{T.removeAll}</Button> : null}
        </div>
        {people.length ? (
          <div className="max-h-96 overflow-auto border-t border-line">
            <table className="w-full min-w-[920px] border-collapse text-sm">
              <thead className="sticky top-0 bg-surface-2 text-left text-xs text-muted">
                <tr>
                  {Object.values(T.cols).map((c) => <th key={c} scope="col" className="px-3 py-2 font-medium">{c}</th>)}
                  <th scope="col" className="px-3 py-2"><span className="sr-only">{T.remove}</span></th>
                </tr>
              </thead>
              <tbody>
                {reviewed.map((r, i) => (
                  <tr key={r.email + i} className="border-t border-line align-middle">
                    <td className="px-3 py-1.5"><input aria-label={`${T.cols.name}: ${r.email}`} className={inputClass} value={people[i].name} onChange={(e) => change(i, { name: e.target.value })} /></td>
                    <td className="px-3 py-1.5 break-all">{r.email}</td>
                    <td className="px-3 py-1.5"><input aria-label={`${T.cols.company}: ${r.email}`} className={inputClass} value={people[i].company} onChange={(e) => change(i, { company: e.target.value })} /></td>
                    <td className="px-3 py-1.5">
                      <select aria-label={`${T.cols.lang}: ${r.email}`} className={inputClass + " min-w-24"} value={r.language} onChange={(e) => change(i, { language: e.target.value as CampaignLanguage })}>
                        <option value="TR">{T.langs.TR}</option>
                        <option value="EN">{T.langs.EN}</option>
                      </select>
                    </td>
                    <td className="px-3 py-1.5">
                      {r.excluded.length ? <><Badge tone="danger">{T.leftOut}</Badge> <span className="text-xs text-danger">{r.excluded.join(", ")}</span></>
                        : r.warnings.length ? <span className="text-xs text-warn">{r.warnings.join(", ")}</span>
                        : <Badge tone="ok">{T.ok}</Badge>}
                    </td>
                    <td className="px-3 py-1.5 text-right"><Button size="sm" variant="ghost" aria-label={`${T.remove} ${r.email}`} onClick={() => setPeople(people.filter((_, j) => j !== i))}>{T.remove}</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <h2 className="font-semibold">{T.preview}</h2>
          {included.length > 1 ? (
            <div className="flex items-center gap-2 text-sm text-muted">
              <Button size="sm" disabled={shown <= 0} onClick={() => setShown(Math.min(shown, included.length - 1) - 1)}>{T.prev}</Button>
              {T.previewOf(Math.min(shown, included.length - 1) + 1, included.length)}
              <Button size="sm" disabled={shown >= included.length - 1} onClick={() => setShown(shown + 1)}>{T.next}</Button>
            </div>
          ) : null}
        </div>
        {current && mail ? (
          <div className="border-t border-line">
            <MailHeader lead={{ Email: current.email }} settings={data.settings} subject={mail.subject} />
            <HtmlPreview body={campaignText(mail.body, current.language, data.settings)} settings={data.settings} height={420} />
          </div>
        ) : (
          <p className="border-t border-line px-4 py-6 text-center text-muted">{T.previewEmpty}</p>
        )}
      </Card>

      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">{T.send}</h2>
        {people.length && errors.length ? <Notice tone="warn">{errors.map((e) => <p key={e}>{e}</p>)}</Notice> : null}
        {many ? <Notice tone="danger">{many}</Notice> : null}
        {never ? <Notice tone="warn">{T.neverContacted(never)}</Notice> : null}
        {guard.reason ? <Notice tone="warn">{guard.reason}</Notice> : null}
        <SendTime value={when} onChange={setWhen} count={included.length} />
        {timeErrors.length ? <Notice tone="danger">{timeErrors.join(" ")}</Notice> : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" busy={busy === "send"} disabled={!ready || when === "" || timeErrors.length > 0 || busy !== null} onClick={() => void save(false)}>
            {when === null ? T.sendTo(included.length) : T.schedule(included.length)}
          </Button>
          <Button busy={busy === "draft"} disabled={!ready || busy !== null} onClick={() => void save(true)}>{T.draft}</Button>
        </div>
      </Card>
    </div>
  );
}

function LeadPicker({ leads, inList, onAdd }: { leads: LeadRow[]; inList: Set<string>; onAdd: (l: LeadRow[]) => void }) {
  if (!leads.length) return <p className="text-sm text-muted">{T.noLeads}</p>;
  return (
    <>
      <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-md border border-line">
        {leads.slice(0, MAX_SHOWN).map((l) => {
          const has = inList.has(l.Email.trim().toLowerCase());
          return (
            <li key={l["Lead ID"]} className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium">{l.Company}</span>
                <span className="block truncate text-xs text-muted">{[l["Contact Name"], l.Email, l.Stage].filter(Boolean).join(" · ")}</span>
              </span>
              <Button size="sm" disabled={has} aria-label={`${T.add} ${l.Company}`} onClick={() => onAdd([l])}>{has ? T.added : T.add}</Button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
        <Button size="sm" onClick={() => onAdd(leads)}>{T.addShown(leads.length)}</Button>
        {leads.length > MAX_SHOWN ? T.more(leads.length - MAX_SHOWN) : null}
      </div>
    </>
  );
}
