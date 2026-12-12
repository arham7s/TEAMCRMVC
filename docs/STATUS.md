# Build status: VCats Deal Desk v2.1 (13 December 2026)

v2.0 is rebuilt on the VC WorkLog codebase. The v0.13 source was lost when the build workspace was
reset, and no copy of the zip could be found. Every VC WorkLog feature is included, with a team layer on top.

Checks: `npm run smoke` runs 61 browser checks in Chrome, all passing. They cover:
- sign-in
- Ideas import, edit, pipeline and pass
- assigning an action item, then Remind
- IC: move, vote and comment with an @mention
- Kevin's notifications and hidden votes
- the Team page and a wrong password
- v2.1: claims, paste-a-link, duplicate alert, digest, owner / whose move / follow / hand over, IC outreach and IC pack, weekly meeting, team feed, funnel and heatmap
- the evaluation Summary
- every page opening, at laptop and phone width
- no console errors

The real Ideas tracker imports as 197 Inbound + 41 Mails rows (checked locally; no real data is in the repo or the preview).

## Team layer (new)

| Feature | Status |
|---|---|
| Sourcing tracker: every visible tab imported with its own columns; real H2 file reads as Outbound 2,345, Inbound 1,043, Startup Meeting 1,041, Events 53, Incubators 25 and 21 rows (about 2 s, ~1.9 MB); hidden tabs skipped. Check-a-company across the tracker, Ideas and pipeline; Log outbound with duplicate warning; "also in" badges; per-person counts; inline edit; paste; re-import skips existing rows; export | Built and tested |
| Sign-in: pick your name; the first sign-in sets a salted password; 14-day session. Hosted: Google sign-in matched to Team emails | Built and tested (preview). Hosted mode written, not run |
| Roles: Admin, Member, Viewer. Viewers can't change anything; the roster is admin-only | Built and tested |
| Every record stamped with who created it and who last changed it | Built and tested |
| Ideas: Inbound and Mails tabs, same columns and dropdowns as the workbook, inline cell editing, paste rows, Excel import (both tabs) and export, future dates flagged, move to pipeline, pass with a reason | Built and tested |
| IC: deals at IC, date, presenter, amount, Pre-IC and Post-IC notes and files, 10-point DD checklist, hidden votes, conditions, admin decision that moves the stage | Built and tested |
| Action items: assign to a teammate, Remind nudge, Mine / Assigned by me / Team tabs, alerts only for the assignee | Built and tested |
| Comments with @mentions on deals and IC cards | Built and tested |
| Notifications bell | Built and tested |
| Team page: per-person load, manage roster | Built and tested |
| Today team strip | Built, lightly tested |
| Evaluation Summary view (key numbers, by section, Still to ask, copy as questions) | Built and tested |
| Activity shows who logged each entry, with a person filter | Built, lightly tested |
| Themes per device | Built, lightly tested |
| Shared Firestore workspace (`workspaces/vcats`) and team rules | Written, not run |

## From VC WorkLog (unchanged)
- Map (mind map and graph), collapsible cards and filters, multi-select sector filter, saved views, deal table.
- Pre-call brief, founder brief, wrap-up, compare, IC one-pager, PDF report.
- Templates, Files (folders, previews, decks), Notes (pinned, flip cards).
- Reminders (natural language, paste a list), Daily Log, Calendar, Follow-ups, Focus.
- Weekly and monthly summaries, analytics, Outreach Sheet, Founders, duplicate merge, custom fields, quick add, ⌘K.

## In v0.13 but not in v2.0 yet
These were in the lost v0.13 code and still need to be rebuilt:
- Thesis page and thesis-fit scoring in the deck analyzer
- Memos library
- Reviews: Review Centre, freeze, My progress, Deal Ledger
- Backfill wizard
- Contacts page (Founders covers most of it)
- Restricted deals
- Trash with 30-day purge
- Audit log
- Stage management
- Help and guided tour
- Advanced filter rules

## Preview
- The preview uses the claude.ai artifact database: anyone the link is shared with sees the same data.
- Password hashes are stored in that shared database, so the preview's sign-in is a convenience, not security.
- The hosted app uses Google sign-in and Firestore rules.
