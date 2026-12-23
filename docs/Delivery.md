# Why is AF-1056 still open?

A buyer has received a replacement load. The ledger shows **0 kg outstanding** and **one open case**. Should the buyer order more material, close the order or review the rejection?

[Open the buyer view in Figma](https://www.figma.com/design/mJCprgULzva8fX0Qs8BGEf/AlloyFlow-%C2%B7-Who-can-close-AF-1056-?node-id=3-79) · [Compare the three states](https://www.figma.com/design/mJCprgULzva8fX0Qs8BGEf/AlloyFlow-%C2%B7-Who-can-close-AF-1056-?node-id=2-2) · [Read the Notion brief](https://app.notion.com/p/AlloyFlow-Why-100-accepted-can-still-mean-open-43f9803cfc86802faedbd638c0c26c4e)

[![Proposed buyer view for AF-1056. Of 46 units of 100 kg, QA accepted 44 on the first ticket and one on the replacement. The original rejected unit remains on record. The issuing buyer must review one case.](media/buyer-handoff.svg)](https://www.figma.com/design/mJCprgULzva8fX0Qs8BGEf/AlloyFlow-%C2%B7-Who-can-close-AF-1056-?node-id=3-79)

*Design proposal using sample data. [Compare the running application's current layout](media/replacement-blocked.png).*

## What I would change

The [current order page](../frontend/src/pages/OrderDetailPage.tsx#L390-L399) already gives the issuing buyer a **Review open case** button. The explanation of the extra weight, the button and the outstanding balance sit in different parts of the page. My question is whether bringing those details together helps the buyer decide what to do first.

I would keep the existing action and move it beside the outstanding balance when the open case is the only blocker. For this order, the panel names the issuing buyer, points to the replacement ticket and explains why no further delivery is needed. Stores and QA can see who owns the decision. They cannot resolve the case.

I ruled out automatic closure because an inspection tells us what passed QA. It does not record the buyer's decision about a supplier discrepancy. I would also avoid adding a warning to every receipt. Most receipts need no intervention.

## Jira delivery record

This is a public snapshot of the [AlloyFlow board](https://shivashishprusty.atlassian.net/jira/software/projects/ALF/boards/1). Jira requires workspace access. The three completed items document checks against existing work. The two open items cover a design proposal and a planned study. The links below let you inspect the evidence without joining the workspace.

| Issue | Status | Acceptance check and evidence |
| --- | --- | --- |
| [ALF-1](https://shivashishprusty.atlassian.net/jira/browse/ALF-1) · Trace the 100 kg rejection | Done | [Two receipts](../backend/tests/test_phase21.py#L164-L272) total 4,600 kg. The 4,400 kg accepted on the first receipt and 100 kg accepted on the second fulfil the order. The original 100 kg rejection stays visible. |
| [ALF-2](https://shivashishprusty.atlassian.net/jira/browse/ALF-2) · Check closure at zero shortfall | Done | At v5, [the buyer's close request returns HTTP 409](../backend/tests/test_phase21.py#L273-L290). The [server checks open cases](../backend/apps/purchasing/services.py#L309-L327) even when nothing is outstanding. |
| [ALF-3](https://shivashishprusty.atlassian.net/jira/browse/ALF-3) · Separate resolution from closure | Done | At v6, the issuing buyer [records the outcome, evidence reference and note](../backend/apps/reconciliation/services.py#L35-L105). Quantities stay the same. A [separate close request](../backend/tests/test_phase21.py#L291-L323) produces the [read-only ledger at v7](media/closed-ledger.png). |
| [ALF-4](https://shivashishprusty.atlassian.net/jira/browse/ALF-4) · Explain the next action | To do | [Design ready for review](https://www.figma.com/design/mJCprgULzva8fX0Qs8BGEf/AlloyFlow-%C2%B7-Who-can-close-AF-1056-?node-id=3-79). In the proposed v5 view, show the blocker and owner beside the balance. Keep the current permissions and separate closure step. Implementation is pending validation. |
| [ALF-5](https://shivashishprusty.atlassian.net/jira/browse/ALF-5) · Test buyer interpretation | To do | Compare the first action on the current screen and the proposed version. Record unnecessary reorders, attempts to close and time to find the case. |

**Evidence detail.** The [walkthrough](../README.md#walkthrough) uses replacement ticket `TEST-W-02` as the supporting reference. The automated test supplies `TEST-EV-01` for the resolution. Both examples use synthetic records.

## What engineering needs to preserve

| Situation | Expected behaviour |
| --- | --- |
| Material is missing or inspection is pending | Keep the existing delivery or QA guidance. Never infer closure eligibility from a rounded percentage. |
| Only an open case blocks closure | Let the issuing buyer review the case. Show the owner to other roles. For multiple cases, open the case list without guessing which one is next. |
| Evidence is missing or the record has changed | Keep the case open on validation failure. If the version is stale, refresh the order and require a fresh decision. |
| The final case is resolved | Check the [server's allowed actions](../frontend/src/pages/OrderDetailPage.tsx#L222-L226) before offering closure. Require explicit confirmation. |
| The order is closed | Preserve both tickets, the QA decision and the buyer's evidence for review. |

## How I would test the design

Recruit five people familiar with purchase orders. Give each person two comparable sample orders, one per layout. Start three people on the existing view and two on the proposed view. Vary the quantities so the second task cannot be answered from memory.

> A supplier has asked whether another truck is needed. What would you tell them, and what would you do next?

Record the first action before asking for an explanation. Time how long it takes to find the case. Note any attempted reorder, premature close or uncertainty over who can act.

**Decision rule.** Advance only if at least four of five people find the case unaided, nobody requests another replacement on the proposed screen, and the new layout reduces wrong first actions or time to the case without worsening the other measure. If both layouts perform equally well, keep the current screen. If the owner is unclear, revise the wording and repeat the task.

This is a planned usability check. Five sessions can surface points of confusion. They cannot establish a production impact estimate.
