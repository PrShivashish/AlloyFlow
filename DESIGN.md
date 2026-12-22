---
name: AlloyFlow
colors:
  primary: "#106554"
  on-primary: "#FFFFFF"
  secondary: "#91401E"
  surface: "#F6F6F1"
  on-surface: "#172925"
  surface-container-lowest: "#FFFFFF"
  on-surface-variant: "#475B55"
  outline: "#677A73"
  outline-variant: "#D6DDD7"
  error: "#A42F2A"
  inverse-surface: "#132D2A"
  inverse-on-surface: "#F6F6F1"
typography:
  headline-lg:
    fontFamily: "IBM Plex Sans"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 40px
  body-md:
    fontFamily: "IBM Plex Sans"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
  label-md:
    fontFamily: "IBM Plex Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
---

# AlloyFlow · Phase 3 design direction

Proposed design brief. Keep existing Phase 2.1 data contracts, authorization, feature flags, accessible labels, retries, filter restoration and exact mass formatting. Treat the offline HTML as a visual reference with four sample checkpoints. Never wire its hardcoded values into the live product.

## Visual identity

Draw from the weighbridge, the inspection stamp and the printed delivery ticket. Deep green ink, warm paper, precise rules, simple original line drawings. Copper marks load or exception details. Avoid a decorative factory photo behind text. Use one distinctive illustration and honest product data. No customer logos, testimonials, compliance badges or operational metrics without evidence.

- Use system fonts first, as in the preview. If local font files are approved, self-host IBM Plex Sans regular and semibold and a single Plex Mono weight with their license. Use tabular numbers for quantities. Reserve monospace for codes and technical labels. Keep text selectable.
- Public heading 36–66 px responsive, application page title 26–32 px, section title 18–20 px, body 16 px, table 14–15 px. Allow 200% zoom. Keep labels in sentence case except established abbreviations.
- Use 4, 8, 12, 16, 24, 32 and 48 px spacing. Give tables a single perimeter and fine row separators. Use 4–8 px radii. Elevation belongs to temporary surfaces. Keep routine states plain. Use dark text on light status fills and pair color with a word or icon.
- White on #106554 for primary actions. Use #88400D on #FFF5EB for unresolved cases, #A42F2A on white for invalid input, #126454 on #EDF6F1 for resolved cases. Light dividers are decorative. Use a darker boundary for controls. Focus outline 3 px with a visible offset and adequate contrast on both surface types.

## Public entry

Lead with “The truck arrived. Can we close the order?” and a technical drawing of a truck on a weighbridge. Explain in one line how stores, QA and buyers settle a delivery. Put “Explore live demo” above the fold on phones as well as desktops. Use the real demo-start action with progress, a recoverable error and no duplicate requests. Sign in is secondary. Offer workspace creation only if available. Clearly identify synthetic data and the temporary nature of the demo. Never delay entry for animation.

Show the optional sample story below the primary action. Label it as an example. Offer four keyboard-accessible controls. Follow AF-1056 through QA, replacement, resolution and closure. Keep all four reachable without scrolling effects or autoplay. In the real demo start with current server data. Never simulate success.

## Work queue

Lead with plant, active role and actionable orders. Use a compact application header or narrow rail at desktop widths, with one primary workflow action matching the signed-in role. Demo controls belong to a distinct strip with one exit control. Keep resets separate from routine work.

- One toolbar for search, supplier and status. Make more filters discoverable and active filters removable. Distinguish totals for the current page from totals for all results.
- Prioritize PO and supplier, material, due date, outstanding kg, waiting for QA in kg, cases and next action. Keep identifiers single-line and quantities right-aligned. If space is short, stack secondary text or use an accessible row detail. Use real links, table headers and actual buttons.
- Give each row one useful next step. A buyer waiting on Stores should see “Waiting for delivery” as text. A Stores user who can proceed sees “Record delivery”. A closed order says “View record”.
- At narrow widths show PO, supplier, due date, outstanding quantity, status and next action first. Keep other facts reachable. Avoid silently clipping tables with body overflow rules. Preserve search, scroll position and pagination on return.

## Order detail and task forms

Show the order, supplier and what must happen next before historical detail. A buyer needs to know what prevents closure. Use “100.000 kg still due · 1 case open” and link to the specific case. When only the case remains, make resolving it the primary action. Do not present a disabled closure action as an invitation to open a dead-end modal.

Use one ledger with numeric columns. Show **accepted / ordered** as fulfillment. Show total received, awaiting QA, rejected and available receiving capacity explicitly. Never count rejected weight toward fulfillment. Explain over-receipt from replacement material in plain language. Show the equation and request identifiers in the expanded audit area. A visual percentage must never round an incomplete order into a ready-to-close state.

Keep receipt and inspection evidence near the affected load. Use visible input labels, kg units and decimal keyboard hints. Keep entered values when server checks fail. Clearly distinguish an unconfirmed save from a rejected submission. Do not regenerate idempotency keys during an identical retry. Require the existing confirmation for irreversible closure. Restore focus after dialogs close.

## Signature acceptance scenario

| Checkpoint | Received kg | Accepted kg | Rejected kg | Outstanding kg | Open cases | Buyer state |
|---|---:|---:|---:|---:|---:|---|
| v3 · QA | 4,500.000 | 4,400.000 | 100.000 | 100.000 | 1 | Two blockers |
| v5 · Replacement accepted | 4,600.000 | 4,500.000 | 100.000 | 0.000 | 1 | Resolve case |
| v6 · Case resolved | 4,600.000 | 4,500.000 | 100.000 | 0.000 | 0 | Ready to close |
| v7 · Closed | 4,600.000 | 4,500.000 | 100.000 | 0.000 | 0 | Read-only |

Awaiting QA is zero at these four checkpoints. At v4 it is 100.000 kg. Never hide that distinction in the live workflow.

## Motion and acceptance

Use native scrolling. Favor CSS for focus, disclosure and button feedback. 120–160 ms for tiny transitions and 180–240 ms for a panel or confirmation. No looping motion in the workspace. Never animate mass values through false intermediate figures. Honor reduced motion, including CSS transitions. No scroll hijacking or entrance delays.

Check 360, 768, 1280 and 1440 CSS pixels, keyboard-only operation, long material names, zero rows, long references, 200% zoom, touch, role switches, empty catalog, first order, spotty connections and stale versions. Check the entire AF-1056 sequence with real sample endpoints in a fresh isolated demo. Test the closed AF-1042 fixture and return-to-queue filters. Preserve all existing tests. Capture before/after screenshots from the same browser, font set and OS. Check for overflow and real keyboard focus in addition to automation.
