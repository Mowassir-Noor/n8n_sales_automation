// Campaigns (one-off emails): recipient lists, checks before sending, and status. Pure, used by the page,
// the server and the MCP tools, so a preview and the emails that go out follow the same rules.
import { CAMPAIGN_MAX_RECIPIENTS, fillCampaign, isSuppressed, sendOnMs, unknownPlaceholders } from "@shared/email";
import type { CampaignLanguage, CampaignRecipient, CampaignRow, CampaignTexts, LeadRow, Snapshot } from "./types";

const EMAIL = /[^\s@"'<>(),;:]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/i;
const EMAIL_ONLY = new RegExp(`^${EMAIL.source}$`, "i");

export const toLanguage = (v: string, fallback: CampaignLanguage = "TR"): CampaignLanguage => {
  const l = v.trim().toLowerCase();
  if (/^(en|eng|english|ingilizce|i̇ngilizce)$/.test(l)) return "EN";
  if (/^(tr|tur|turkish|türkçe|turkce)$/.test(l)) return "TR";
  return fallback;
};

export function recipientFromLead(l: LeadRow): CampaignRecipient {
  return { name: l["Contact Name"].trim(), email: l.Email.trim().toLowerCase(), company: l.Company.trim(), leadId: l["Lead ID"], language: toLanguage(l.Language) };
}

// ---- Pasted text, CSV and spreadsheet rows ---------------------------------

/** Splits pasted or CSV text into cells. The delimiter is tab, semicolon or comma, whichever the first lines use. */
export function splitTable(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const head = src.split("\n").slice(0, 5).join("\n");
  const delim = ["\t", ";", ","].find((d) => head.includes(d)) ?? "\t";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/[^a-z]/g, "");
const COLUMNS: Record<"email" | "name" | "surname" | "company" | "language", string[]> = {
  email: ["email", "eposta", "mail", "emailaddress", "epostaadresi", "mailadresi"],
  name: ["name", "fullname", "contact", "contactname", "firstname", "ad", "adi", "isim", "adsoyad", "adisoyadi", "isimsoyisim", "yetkili", "kisi"],
  surname: ["surname", "lastname", "soyad", "soyadi", "soyisim"],
  company: ["company", "companyname", "firma", "firmaadi", "sirket", "sirketadi", "kurum", "organization"],
  language: ["language", "lang", "dil"],
};

/**
 * Table rows -> recipients. With a header row (English or Turkish names) columns are taken by name; without one,
 * the cell with an @ is the email and the next texts are name, then company. Rows without an email are returned in `noEmail`.
 */
export function parseRecipients(table: string[][], fallback: CampaignLanguage): { recipients: CampaignRecipient[]; noEmail: string[] } {
  const col: Partial<Record<keyof typeof COLUMNS, number>> = {};
  let start = 0;
  // Spreadsheets often have a title line above the header.
  for (let i = 0; i < Math.min(table.length, 10) && !table[i].some((c) => EMAIL.test(c)); i++) {
    const keys = table[i].map(plain);
    if (!keys.some((k) => COLUMNS.email.includes(k))) continue;
    for (const f of Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]) {
      const at = keys.findIndex((k) => COLUMNS[f].includes(k));
      if (at >= 0) col[f] = at;
    }
    start = i + 1;
    break;
  }
  const recipients: CampaignRecipient[] = [];
  const noEmail: string[] = [];
  for (const r of table.slice(start)) {
    const at = (f: keyof typeof COLUMNS) => (col[f] === undefined ? "" : (r[col[f]] ?? "").trim());
    const source = col.email !== undefined ? at("email") : r.find((c) => EMAIL.test(c)) ?? "";
    const email = EMAIL.exec(source)?.[0].toLowerCase() ?? "";
    if (!email) { noEmail.push(r.filter(Boolean).join(", ")); continue; }
    if (col.email !== undefined) {
      const name = [at("name"), at("surname")].filter(Boolean).join(" ");
      recipients.push({ name, email, company: at("company"), leadId: "", language: toLanguage(at("language"), fallback) });
    } else {
      // "Ayşe Kara <ayse@…>" keeps its name.
      const inline = source.replace(EMAIL, "").replace(/[<>"]/g, "").trim();
      const rest = [inline, ...r.filter((c) => c !== source)].filter(Boolean);
      const lang = rest.find((c) => /^(tr|en)$/i.test(c));
      const [name = "", company = ""] = rest.filter((c) => c !== lang);
      recipients.push({ name, email, company, leadId: "", language: toLanguage(lang ?? "", fallback) });
    }
  }
  return { recipients, noEmail };
}

// ---- Checks before sending --------------------------------------------------

export type ReviewedRecipient = CampaignRecipient & {
  /** Why this person will not get the email (empty = will be sent). */
  excluded: string[];
  /** Worth knowing, but the email still goes. */
  warnings: string[];
};

/** Problems with the campaign itself, in plain sentences. */
export function textErrors(texts: CampaignTexts): string[] {
  const errs: string[] = [];
  const langs = (["TR", "EN"] as const).filter((l) => texts[l] && (texts[l]!.subject.trim() || texts[l]!.body.trim()));
  if (!langs.length) errs.push("Write a subject and a text in at least one language.");
  for (const l of langs) {
    const t = texts[l]!;
    const name = l === "TR" ? "Turkish" : "English";
    if (!t.subject.trim()) errs.push(`The ${name} subject is empty.`);
    if (!t.body.trim()) errs.push(`The ${name} text is empty.`);
    if (/\n/.test(t.subject.trim())) errs.push(`The ${name} subject must be one line.`);
    const unknown = [...new Set(unknownPlaceholders(t.subject + "\n" + t.body))];
    if (unknown.length) errs.push(`The ${name} text has ${unknown.join(", ")}, which cannot be filled in. Only {name} and {company} work.`);
  }
  return errs;
}

export function reviewRecipients(recipients: CampaignRecipient[], texts: CampaignTexts, snap: Pick<Snapshot, "leads" | "suppression">): ReviewedRecipient[] {
  const byEmail = new Map<string, LeadRow[]>();
  for (const l of snap.leads) {
    const e = l.Email.trim().toLowerCase();
    if (e) byEmail.set(e, [...(byEmail.get(e) ?? []), l]);
  }
  const seen = new Set<string>();
  return recipients.map((r) => {
    const email = r.email.trim().toLowerCase();
    const leads = byEmail.get(email) ?? [];
    const t = texts[r.language];
    const all = t ? t.subject + "\n" + t.body : "";
    const excluded: string[] = [];
    const warnings: string[] = [];
    if (!EMAIL_ONLY.test(email)) excluded.push("not a valid email address");
    else if (seen.has(email)) excluded.push("already in this list");
    seen.add(email);
    if (isSuppressed(email, snap.suppression)) excluded.push("on the suppression list");
    if (leads.some((l) => l["Opt-out"].trim() === "Yes" || l.Stage === "Opted out")) excluded.push("opted out");
    if (leads.some((l) => l.Stage === "Bounced")) excluded.push("an earlier email bounced");
    if (!t?.subject.trim() || !t.body.trim()) excluded.push(`no ${r.language === "TR" ? "Turkish" : "English"} text`);
    if (/\{\s*company\s*\}/i.test(all) && !r.company.trim()) excluded.push("the text uses {company} but the company is empty");
    if (/\{\s*name\s*\}/i.test(all) && !r.name.trim()) warnings.push("no name, so {name} is left out");
    if (!leads.some((l) => l["Sent At"].trim())) warnings.push("never contacted before");
    return { ...r, email, leadId: r.leadId || leads[0]?.["Lead ID"] || "", excluded, warnings };
  });
}

export function campaignEmail(r: CampaignRecipient, texts: CampaignTexts): { subject: string; body: string } {
  const t = texts[r.language] ?? { subject: "", body: "" };
  return { subject: fillCampaign(t.subject, r).trim(), body: fillCampaign(t.body, r) };
}

/** Problems with the requested time. "" (as soon as possible) is fine. */
export function sendOnErrors(sendOn: string, now: Date = new Date()): string[] {
  if (!sendOn) return [];
  const at = sendOnMs(sendOn);
  if (at === null) return ["The send time must look like 2026-12-31 14:30 (Istanbul time)."];
  if (at < now.getTime() - 60_000) return ["The send time is in the past."];
  if (at > now.getTime() + 366 * 86400_000) return ["The send time is more than a year away."];
  return [];
}

export const tooMany = (n: number) => (n > CAMPAIGN_MAX_RECIPIENTS ? `A campaign can have at most ${CAMPAIGN_MAX_RECIPIENTS} recipients.` : "");

// ---- Status -------------------------------------------------------------------

export type CampaignState = "draft" | "waiting" | "sending" | "sent" | "skipped" | "failed" | "cancelled" | "test";

export function rowState(r: CampaignRow): CampaignState {
  const s = r.Status.trim().toLowerCase();
  if (s.startsWith("test")) return "test";
  if (r["Sent At"].trim() || s === "sent") return "sent";
  if (s === "ready") return "waiting";
  if (s === "sending") return "sending";
  if (s.startsWith("failed")) return "failed";
  if (s.startsWith("skipped")) return "skipped";
  if (s === "cancelled") return "cancelled";
  return "draft";
}

export type Campaign = {
  name: string;
  rows: CampaignRow[];
  counts: Record<CampaignState, number>;
  /** Earliest Send On of the rows still waiting ("" = as soon as possible). */
  sendOn: string;
};

/** One entry per campaign, newest (last in the sheet) first. Rows made only for tests are left out. */
export function groupCampaigns(rows: CampaignRow[]): Campaign[] {
  const map = new Map<string, Campaign>();
  for (const r of rows) {
    const state = rowState(r);
    if (state === "test") continue;
    const key = r.Campaign.trim().toLowerCase();
    let c = map.get(key);
    if (!c) {
      c = { name: r.Campaign.trim(), rows: [], counts: { draft: 0, waiting: 0, sending: 0, sent: 0, skipped: 0, failed: 0, cancelled: 0, test: 0 }, sendOn: "" };
      map.set(key, c);
    }
    c.rows.push(r);
    c.counts[state]++;
  }
  for (const c of map.values()) {
    c.sendOn = c.rows.filter((r) => rowState(r) === "waiting").map((r) => r["Send On"].trim()).sort()[0] ?? "";
  }
  return [...map.values()].reverse();
}

export function findCampaign(rows: CampaignRow[], name: string): Campaign | undefined {
  return groupCampaigns(rows).find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
}

/** The sender takes one email every 3 minutes. */
export const MINUTES_PER_EMAIL = 3;
