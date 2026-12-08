# Three audiences: exporters, brands, importers (8 Dec 2026)

Since 8 Dec 2026 the pipeline prospects three audiences with equal standing: **exporters** (manufacturers that sell to the EU, the original flow), **brands** and **importers**. Where this page and `workflows.md` or `nil-rules-2026-11-23.md` differ, this page is the newer one.

## How a lead's audience is recorded

`Segment` holds it, so no new column was added:

| Audience | Segment | Wave | Language |
|---|---|---|---|
| Exporter | Nil's exporter segments (`Hazır giyim / konfeksiyon`, `Entegre tesis`, …) | `1` / `2` / … as before | Turkish in Turkey, English elsewhere |
| Brand | `Marka` | `1` | Turkish for Turkish brands, English elsewhere |
| Importer | `İthalatçı` (new) | `1` | English (importers are EU-based) |

## WF0 Company discovery

- The weekly target (Settings `Weekly New Leads`, default 25) is split in thirds: 9 exporters, 8 brands, 8 importers at 25. Each audience has its own cap in `Dedupe and Assign IDs`.
- Exporter briefs are unchanged (Settings `Target Countries`, fallback countries when short). The fallback only tops up exporters.
- Brand and importer briefs live in `Build Search Plan` (`BUYER_COUNTRIES` and `buyerHints`): Germany, Netherlands, France, Spain, Italy, Poland, Denmark, Sweden, Belgium, Austria, plus Turkish brands that sell in the EU. Each search has one query in the country's own language. The countries rotate by week, so a run does not always start with Germany.
- Each brief carries its own system prompt (`system`): brands are own-label fashion, apparel or home textile brands, ideally 100 to 2,500 employees, with evidence on suppliers or sourcing; importers are EU companies that import textiles made outside the EU and sell to retailers. `Research Notes` starts with `Sourcing evidence:` for them.
- The Telegram summary shows the split by audience.

## WF1 Lead research

- New class `importer` → `İthalatçı`. `excluded` now means a trader in the producing country, so an EU importer is not thrown out as a wholesaler.
- The prompt is told what discovery found (`Found by discovery as`).
- A company that sells its own consumer label in the EU (own stores, own online shop or EU retailers stocking it) is a brand, even when it also has its own factories or makes for other brands (Mowassir, 8 Dec 2026). It gets the brand emails, not the exporter ones.
- Brands and importers: contact 1 is the CEO, managing director or general manager, then export manager, sustainability manager, board member (Nil's brand list, section 6). Contact 2 is the head of sustainability, CSR, compliance or quality. They now get a second-contact row (`-B`) like exporters.
- For brands and importers `Export Volume` holds yearly revenue; the size floor (100 staff or about 5 million USD) and the 2,500-employee bespoke rule apply as before.

## WF2 and WF5 emails

- Brands keep Nil's templates (sections 14, 14.1, 15.3, 15.4).
- Importers get the brand template with two sentences adapted: "As the importer, [company] carries the legal responsibility for the textiles it places on the EU market." and "TexProve gives importers and brands one platform to request and verify it:". Follow-ups use the brand follow-up texts.
- `Compliance check` (WF2) and the dashboard's copy accept the 27 EU countries as well as the exporter countries.

## Dashboard, ClickUp

- `dashboard/shared/email/checkDraft.js` and `DB - Lead action` (`Plan Write`): EU countries allowed; importers checked against the brand value sentence.
- ClickUp `Segment` has a new option `İthalatçı`, so WF7 can sync importer rows.

## Open questions for Nil

1. Countries for brands and importers (default: the ten above plus Turkish brands). UK, Switzerland and Norway are left out because the EU rules do not bind them directly.
2. Who the second contact is at brands and importers (default: head of sustainability, CSR or compliance). Decision log open point 4.
3. Wording of the importer email and follow-ups (default: the brand template, adapted as above).
4. Whether the head of sourcing may be targeted at brands and importers. Today purchasing roles are never targeted.
5. Whether an even split is right, or brands and importers should start smaller until replies come in.
