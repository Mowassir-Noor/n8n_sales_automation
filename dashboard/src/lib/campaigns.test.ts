import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import { campaignText, fillCampaign, sendOnMs } from "@shared/email";
import { groupCampaigns, parseRecipients, reviewRecipients, sendOnErrors, splitTable, textErrors } from "./campaigns";
import { readXlsx } from "./xlsx";
import type { CampaignRow, LeadRow } from "./types";

const lead = (o: Partial<LeadRow>) => ({ "Lead ID": "L1", Email: "", "Opt-out": "", Stage: "Sent", "Sent At": "x", ...o }) as LeadRow;
const person = (o = {}) => ({ name: "Ayşe", email: "ayse@example.com", company: "Örnek", leadId: "", language: "TR" as const, ...o });

describe("campaign text", () => {
  it("fills placeholders and drops the space of an empty one", () => {
    expect(fillCampaign("Merhaba {name}, {Company}", { name: "Ayşe", company: "X $& Y" })).toBe("Merhaba Ayşe, X $& Y");
    expect(fillCampaign("Merhaba {name},", {})).toBe("Merhaba,");
  });
  it("adds signature and opt-out by language", () => {
    expect(campaignText("Hi\r\n", "en", { "Sender Name": "D", "Opt-out EN": "stop", "Opt-out TR": "ret" })).toBe("Hi\n\nD\n\nstop");
  });
  it("reads Send On as Istanbul time", () => {
    expect(sendOnMs("2026-12-22")).toBe(Date.parse("2026-12-22T09:00:00+03:00"));
    expect(sendOnMs("2026-12-22 14:30")).toBe(Date.parse("2026-12-22T14:30:00+03:00"));
    expect(sendOnMs("22.12.2026")).toBeNull();
    expect(sendOnErrors("2026-12-22 14:30", new Date("2026-12-22T12:00:00Z"))).toHaveLength(1);
    expect(sendOnErrors("2026-12-22 14:30", new Date("2026-12-22T11:00:00Z"))).toHaveLength(0);
  });
  it("names empty fields and unknown placeholders", () => {
    expect(textErrors({})).toHaveLength(1);
    expect(textErrors({ TR: { subject: "", body: "x {isim}" } })).toHaveLength(2);
  });
});

describe("recipient lists", () => {
  it("reads Turkish headers in any order, below a title line", () => {
    const { recipients, noEmail } = parseRecipients(splitTable("Katılımcılar\nŞirket;E-posta;Ad;Soyad;Dil\n\"Örnek; Tekstil\";A@Example.com;Ayşe;Kara;EN\nX;;Boş;;"), "TR");
    expect(recipients).toEqual([{ name: "Ayşe Kara", email: "a@example.com", company: "Örnek; Tekstil", leadId: "", language: "EN" }]);
    expect(noEmail).toEqual(["X, Boş"]);
  });
  it("reads plain lines without a header", () => {
    const { recipients } = parseRecipients(splitTable("Ayşe Kara\ta@example.com\tÖrnek\nb@example.com\nMert <m@example.com>"), "EN");
    expect(recipients.map((r) => [r.name, r.email, r.company, r.language])).toEqual([["Ayşe Kara", "a@example.com", "Örnek", "EN"], ["", "b@example.com", "", "EN"], ["Mert", "m@example.com", "", "EN"]]);
  });
  it("leaves out people who must not be emailed and flags new ones", () => {
    const snap = {
      leads: [lead({ Email: "ayse@example.com" }), lead({ Email: "b@example.com", Stage: "Bounced" }), lead({ Email: "o@example.com", "Opt-out": "Yes" })],
      suppression: [{ Email: "", Domain: "blocked.example.org", Reason: "", Date: "" }],
    };
    const r = reviewRecipients([person(), person(), person({ email: "b@example.com" }), person({ email: "o@example.com" }), person({ email: "x@blocked.example.org" }), person({ email: "n@example.com" }), person({ email: "e@example.com", language: "EN" })],
      { TR: { subject: "s", body: "b" } }, snap);
    expect(r.map((x) => x.excluded.length)).toEqual([0, 1, 1, 1, 1, 0, 1]);
    expect(r[0]).toMatchObject({ leadId: "L1", warnings: [] });
    expect(r[5].warnings).toEqual(["never contacted before"]);
  });
  it("reads an .xlsx file", async () => {
    const strings = "<sst><si><t>E-posta</t></si><si><r><t>Ay</t></r><r><t xml:space=\"preserve\">şe &amp; Co</t></r></si></sst>";
    const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Ad</t></is></c><c r="C1" t="s"><v>0</v></c></row><row r="2"/><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="1"/><c r="C3" t="str"><v>a@example.com</v></c></row></sheetData></worksheet>';
    const file = zip({ "xl/sharedStrings.xml": strings, "xl/worksheets/sheet1.xml": sheet });
    const rows = await readXlsx(file);
    expect(rows).toEqual([["Ad", "", "E-posta"], ["Ayşe & Co", "", "a@example.com"]]);
    await expect(readXlsx(new ArrayBuffer(40))).rejects.toThrow(/not an .xlsx/);
  });
});

it("groups rows by campaign, newest first, without test rows", () => {
  const row = (o: Partial<CampaignRow>) => ({ Campaign: "A", Status: "Ready", "Sent At": "", "Send On": "", ...o }) as CampaignRow;
  const g = groupCampaigns([row({ "Sent At": "x" }), row({ "Send On": "2026-12-23 10:00" }), row({ Campaign: "T", Status: "Test sent" }), row({ Campaign: "B", Status: "Failed: x" })]);
  expect(g.map((c) => c.name)).toEqual(["B", "A"]);
  expect(g[1]).toMatchObject({ sendOn: "2026-12-23 10:00", counts: { sent: 1, waiting: 1 } });
});

function zip(files: Record<string, string>): ArrayBuffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, Buffer.from(name));
    parts.push(local, Buffer.from(name), data);
    offset += 30 + name.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  const all = Buffer.concat([...parts, dir, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength) as ArrayBuffer;
}
