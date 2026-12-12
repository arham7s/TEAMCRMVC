# VCats Deal Desk (v2.0)

The Venture Catalysts team CRM: Arham (Admin), Reshma, Raunak, Kevin and Hargun.

v2.0 is rebuilt on the **VC WorkLog** codebase, so the team gets every WorkLog feature, with a team layer on top.

## Team layer (new in Deal Desk)
- **Sign-in and roles.** Admin, Member or Viewer. Every record remembers who added it and who last changed it.
  Viewers can see everything but can't change anything.
- **Sourcing.** The H2 sourcing tracker as one shared workbook. Outbound, Inbound, Startup Meeting, Events and Incubators come in from Excel with their own columns.
  - **Check a company** shows whether anyone has already logged a startup: who, when, which sheet and what happened. It searches by name or website across the tracker, Ideas and the pipeline.
  - **Log outbound** fills in today's date and your name, and warns about duplicates as you type.
  - Each row shows the other sheets it also appears in.
  - Per-person counts for this week and this month; click a name to filter.
  - Status filters, paste rows, re-import an updated workbook (rows already here are skipped), export back to Excel, and move a row to the pipeline.
  - ⌘K searches the tracker too.
- **Ideas.** The Ideas tracker workbook, with its Inbound and Mails tabs, the same columns and the same dropdowns.
  - Edit any cell in place.
  - Paste rows from Excel, or import or export the whole workbook (both tabs at once).
  - Future dates are flagged.
  - **Pipeline** creates the deal. Passing asks for a reason.
- **IC.** Every deal at IC:
  - IC date, presenter and amount
  - Pre-IC and Post-IC notes and files
  - a 10-point due-diligence checklist
  - votes that stay hidden until you vote
  - conditions, and the decision (Approve, Defer or Not approved, admin only), which moves the deal's stage
- **Action items.** The WorkLog reminders, made shared.
  - Assign an item to a teammate; they get notified.
  - **Remind** nudges them; you're told when they finish.
  - Three tabs: **Mine**, **Assigned by me** and **Team**.
  - Due-time alerts go only to the person the item is assigned to.
- **Comments.** On every deal (Comments tab) and on IC cards. Type `@` to mention someone.
- **Notifications bell.** Shows items given to you, nudges, @mentions, deals moving to IC, IC decisions, and items falling due.
- **Team page.** Each person's open and overdue items, plus calls, outreach, ideas and comments this week. Admins add people, set emails and roles, reset passwords and remove people.
- **Today.** A team strip: new ideas this week, deals at IC (with how many still need your vote), your action items and unread notifications.
- **Evaluations.** A **Summary** view with the key numbers, answers by section, and **Still to ask**, which you can copy as founder questions.
- **Activity.** Shows who logged each entry. Filter by person.
- **Themes.** Your theme is saved on your own device.

- **VC WorkLog data.** Settings → **Add VC WorkLog data** brings in a WorkLog backup on top of what's here: companies, logged days, outreach, evaluations, notes and reminders. Nothing already here is removed, and companies with the same name are matched rather than duplicated.

- **Private vs shared.** Each person has their own private workspace: Today, Daily Log, Focus, Calendar, Follow-ups, Outreach Sheet, Notes, Activity and Reports. Shared with the team: Sourcing, Ideas, Pipeline, IC, Evaluations, comments, Templates, action items given to someone, and notes marked *Shared with team*. The Team page explains this under **Who sees what**.

### Team features (v2.1)
- **Claims**: "I'm reaching out" marks a startup as yours for 14 days; logging into Outbound claims it automatically. Check a company shows who has it.
- **Duplicate alert**: two people logging the same startup within a week are both notified.
- **One founder record** across companies, the Ideas tracker and sourcing sheets (founder, email, phone and LinkedIn columns).
- **Deal owner and whose move** (us / founder / IC) on every company, a **My deals** card on Today, **Hand over** with a note that notifies the new owner, and **Follow** for stage moves, comments and IC.
- **Unassigned** filter on sourcing sheets for inbound triage; grab a row or assign it.
- **Weekly meeting** page (copy as text, print to PDF), **Team feed** (shared work only), **Funnel** by person and source, and a **sector heatmap**.
- **IC pack**: one-click printable HTML with evaluation, notes, DD checklist, conditions, votes and comments. **IC member outreach** log with counts on the IC members page.
- **Daily digest** on Today: what changed since you last looked.
- **Paste a link** (website or LinkedIn) to fill a new sourcing row.
- **Import mapping** per tab is remembered (e.g. a Tracxn export).
- **Templates** gain `{{owner}}`, and founder/sector/email fall back to the Ideas tracker and sourcing sheets.

## From VC WorkLog (all kept)
- Map: a mind map and a graph of companies.
- Collapsible cards and filters, multi-select sector filter, saved views, deal table, next step and last touch.
- Pre-call brief and founder brief, wrap-up, compare, IC one-pager, PDF reports.
- Templates library, Files with folders and in-app previews (Excel, Word, PDF and PowerPoint), pitch decks.
- Notes: pinned, flip cards, tagged to companies.
- Reminders: natural-language dates, paste a whole list at once.
- Weekly and monthly summaries, analytics, weekly digest, morning brief.
- Outreach Sheet with events, founders directory, duplicate merge, custom fields, quick-add bookmarklet, ⌘K search.

## Run
`npm install`, then `npm run dev`. Without Firebase settings, data stays in the browser.

See [DEPLOY.md](DEPLOY.md) for GitHub, Firebase and Vercel setup.

## Data
The repo ships with **no real data**. Import the Ideas tracker and evaluation sheets from inside the app. **Explore with sample data** loads made-up companies only.
