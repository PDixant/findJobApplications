# Pathfinder guide

Everything in detail. New here? Start with the [README](../README.md).

**Using it:** [How it finds jobs](#how-it-finds-jobs) · [Settings](#settings) · [Finding new companies](#finding-new-companies) · [Your company list](#your-company-list) · [Running by itself](#running-by-itself) · [Updates](#updates)

**Applying:** [AI help (incl. free Ollama)](#ai-help-claude-gemini-openai-or-free-ollama) · [The fine print](#the-fine-print) · [People you know](#people-you-know) · [Recruiter emails](#recruiter-emails) · [Pipeline and follow-ups](#pipeline-and-follow-ups) · [Phone alerts](#phone-alerts)

**Reference:** [What leaves your computer](#what-leaves-your-computer) · [Where your keys are kept](#where-your-keys-are-kept) · [Staying safe](#staying-safe) · [Commands](#commands) · [Your files](#your-files) · [Opening the app](#opening-the-app) · [The Windows installer](#the-windows-installer) · [For developers](#for-developers)

---

## How it finds jobs

- **Every company, every run.** The ones with no job board found, or nothing Pathfinder can read, are tried once a day. A careers site that is slow to answer, or asks for a long pause, is left for the next run. Each company's job board is read through its public feed, usually in one request. For a company whose board isn't known yet, Pathfinder reads its careers page, which usually names the board.
- **Two lists.** Every open posting is saved in `postings.db` (and `all_postings.csv` for Excel, which lists only postings first seen in the last 24 hours, or since the run before if that was longer ago, so it stays small; change that with `all_postings_hours` under `[advanced]`, or set `all_postings_csv = ""` to stop writing it). Only postings that pass your filters become your **matches**. Filtering happens on your computer, so after changing a filter, **Re-filter saved postings** (offered right after you save, and under **Other ways to run**) applies it instantly without asking any website again.
- **Why it's here.** Open any match to see which of your titles, regions and skills it matched, so you can tune your filters.
- **Five days of fresh postings.** Jobs shows the last five days by default; choose **Any time** to look further back. After each run, untracked postings taken down more than five days ago are deleted, and old open ones lose their descriptions but keep enough information to avoid appearing as new. Tracked jobs, including applications and their descriptions, aren't removed by cleanup. You can override disk retention with `keep_postings_days` under `[advanced]` (0 keeps everything); existing explicit values are preserved.
- **Best matches first.** Every match gets a score from plain rules, no AI: title words (front end, full stack and web move a job up; backend, platform, data or hardware move it down), Senior or Lead roles (lower), the years it asks against yours, how many of your skills the description mentions, your regions in the order you listed them, recruiting agencies (lower), a listed pay range, and reposted or long-open jobs. **Match** shows the score out of 100 (75 and up is Strong, 60 Good, 40 Fair) with its biggest reason, and opening a job lists every reason. The list starts newest first; **Best match** puts the highest scores first, and Pathfinder remembers your choice. Tune it under **Settings → Which jobs → Best matches first**.
- **It learns from you.** Jobs you mark Applied (or Interviewing, Offer, Rejected) teach it what you want and jobs you mark Skipped teach it what you don't, by company, title words and skills. Opening a posting from Pathfinder counts as half an application's worth of interest. Place and level keep their own rules, so applying to one California job doesn't move every California job up.
- **Postings you open.** Every click on a posting's link is logged in `postings.db` with the screen it came from. A job you opened but never marked shows **Opened**, and **More → Only → Opened, still marked New** lists them so you can mark the ones you applied to.
- **The same job once.** A job posted several times (same company, same title) shows once, marked "Posted 8 times". **More → Show every posting of the same job** lists them all.
- **One board, one company.** When two companies in your list read the same job board, its jobs are listed once, under the company whose name is the board's (yours before one a run added). The other shows **SAME BOARD** on Companies and isn't read again until you give it its own board.
- **Added companies that don't fit.** A company that search or an open list added, and whose board has had no job in your places for 3 runs in a row, is turned off, with a note saying why. Turn it back on from Companies. Search also skips recruiting agencies.
- **One run at a time.** A second run, from the app or a terminal, waits its turn.
- **Polite to job sites.** Requests are spaced out. If a site says "too many requests", Pathfinder waits as asked and comes back on the next run.
- **New since your last run.** **Today** lists what your latest run found apart from what came earlier in the day, and **Jobs → Found: Your last run** filters to the same jobs. Run it at night and again in the morning, and the morning list is just what was posted overnight.
- **New becomes Old after two days.** A match still marked New is Old once it is more than two days old (the board's posted date, or when Pathfinder found it if the board gave no date). Opening the app to look at your last run keeps that run's New matches New for 24 hours, even when the run's dates are already older than two days. After that day they become Old too. Applied, Interviewing, Offer, Rejected and Skipped are never changed.
- **"What did I miss?"** Under **Run now**, **Other ways to run → Run and list what's new** shows only postings that appeared since you last looked.
- **Every step shows.** After the job boards are read, a run still saves the postings, finds your matches, writes `all_postings.csv` and saves your tracker. **Today** lists those steps as they happen, and **Cancel** gives way to "Finishing up" once there's nothing left to stop.

## Settings

Change them in the app under **Settings**. Beside the form, **In plain words** sums up what they do: the checks a job must pass, how new companies are found and what else is on. As you edit, it shows the result of your unsaved changes and marks each check they affect.

> [!NOTE]
> Your settings are saved in `my_settings.toml`, made the first time you run Pathfinder from `config.toml` (the starting point everyone shares). Only your copy ever changes, and git ignores it. Updates never touch it, and your changes never reach anyone else.

Settings has seven tabs:

| Tab | What's in it |
|---|---|
| **Which jobs** | Titles to include and skip, tech the description must mention, how recently it was posted, your years of experience, and your regions and places to skip |
| **Finding companies** | The web search (service, how often, job sites, places, your own searches and a monthly limit) and companies' own careers pages |
| **Runs and alerts** | When it runs by itself, whether it keeps running after you close it, desktop pop-ups, "since last check" and phone alerts |
| **Claude and email** | What Claude can see, fit scores, a monthly limit, your resume files, recruiter emails and people you know |
| **Keys** | Your keys, saved in your computer's password store |
| **Appearance** | Light, dark, or match your computer, and a theme: Kanso, one of its colours, [Sandhyā](design/README.md#sandhyā) or [Utthāna](design/README.md#utthāna) |
| **Updates** | Your version, what's new and the Update button |

**Years of experience.** Set yours, and postings asking for more (for example "8+ years of experience") are left out. **Stretch allowance** lets through jobs asking for a little more than you have: with 5 years and an allowance of 1, a 6+ year job counts and a 7+ doesn't. Choose **flag** instead of **skip** to keep those jobs, marked with the years they ask for.

> [!TIP]
> Prefer a text editor? `my_settings.toml` has a note above every setting. A typo stops the run and names the line.

## Your resume

**Settings → Which jobs → Your resume** has two uploads. **Upload PDF** saves `resume/resume.pdf` for skills, Match ranking, fit scores, and recruiter emails. **Upload .tex** saves `resume/resume.tex` for Convert / Tailor. Replacing one keeps the old copy in `resume/previous` and leaves the other file alone.

Pathfinder then reads your skills from it, on your computer and without AI:

- **As a filter.** A posting has to mention at least **2** of your skills to be a match (**Skills a job must mention**). Raise it to be stricter, or set 0 to turn the filter off. Jobs already in your matches stay.
- **For the order.** Matches that mention more of your skills come first, and opening a job lists them.
- **Gap list (beta).** Optional. Turn on **Resume gap list (beta)** under Which jobs. Opening a match then shows which required skills you have, which are missing, and which are only preferred — still on your computer, with no Claude call. It is a checkable list, not a second Match percent.

Check the list after an upload: add a skill it missed, or remove one you'd rather not be matched on. **Jobs → Found on Google** says when a job was left out for this.

## Finding new companies

Your list only covers companies you already know. To find more, Pathfinder runs the same search you'd type into Google, once or twice a day, for postings from the past day:

```text
site:jobs.ashbyhq.com (intitle:"Frontend" OR intitle:"Full Stack") ("Vancouver" OR "Canada")
```

Every result links to a company's job board, so new companies are added and read directly from then on.

1. Sign up at [serper.dev](https://serper.dev) (2,500 free searches, no card).
2. Paste the key under **Settings → Keys**.

**Seeing and editing the searches.** **Settings → Finding companies** lists every search exactly as it will be sent, updated as you edit:

- **Built searches** are as few as cover every job site and title. One search can ask a few job sites at once (`(site:jobs.lever.co OR site:greenhouse.io)`), since each result's link names its own job board. **Sites per search** (2 by default) caps that: sites in one search share its result pages, so more sites per search saves queries but finds fewer companies.
- **Places** can be left empty to search everywhere. Your regions under **Which jobs** still decide which jobs reach your tracker, so an empty list only widens which companies get found. Repeated titles are left out ("Front-End" after "Front End", or "Senior Frontend Engineer" when "Frontend" is there), and the rest are split so no search passes 32 words, the most Google reads. `OR` doesn't count. Google accepts longer searches, but ignores everything after the 32nd word without saying so.
- **Same titles as Which jobs** searches for your job titles instead of a separate list.
- **Your own searches**: one per line, in Google's search syntax. Keep a `site:` part so results link to job boards. **How to write a search**, under the box, explains the syntax.
- **Search builder**, under the box, writes searches for you. Pick job boards, titles and places; it splits them so none is too long, says how many queries they use, and points out anything that would waste them. **Try in Google** opens one in your browser for free.
- **All results** keeps reading past **Pages per search** while a page still finds a company you don't have, up to 10 pages a search and 40 queries a run.
- **Leave out words** is best left empty. It looks at the whole posting, so "India" also hides a Toronto job at a company with an office there.
- **Edit** on any search puts it in **Your own searches**, selected and ready to change, and takes the built one out so it doesn't run twice. **Remove** turns a search off; removed built searches wait under **Removed searches** to be brought back. Turn off **Built searches** to run only yours.

> [!IMPORTANT]
> Each search reads up to **Pages per search** result pages, so a run uses about *searches × pages* queries. 3 pages is plenty. **Monthly search limit** is a hard stop.

**How each search is doing.** **Companies → Finding new companies → How each search is doing** keeps a running score for every search: how many runs it has had, the new companies it found, how many of its results were companies you already watch, and how many matches have come from the companies it found. **Results** shows every link from its latest run and what became of it: a company added, one you already watch, one an earlier search had, or a link that isn't a job board.

**Every job Google found.** **Jobs → Found on Google** lists each job from your latest web searches with what happened to it: in your matches, left out (and which of your settings left it out), or not read. Google hides the address of most results behind its own redirect; with a Serper key, Pathfinder asks Serper for the real one, which is free.

**Searches that stop paying off are taken out.** A search gets 6 runs (**Runs before a search is judged**) to find a new company. One that finds none is taken out. One that finds companies, but none that ever has a job for you, gets twice as many runs. A search with any match from its companies stays. Taken-out searches wait under **Taken out for not paying off**, with the reason, both on Companies and in **Settings → Finding companies**. **Bring back** runs one again with a fresh start. Turn this off with **Take out weak searches**.

### Companies with no job board

Some companies have no job board Pathfinder knows, or a careers page that shows nothing it can read. Each run looks up some of them (**Companies with no job board to look up each run**, 50 by default):

1. **The open company list first.** If the company's name is a board in the list, one request confirms it. No search is used.
2. **Then one web search each.** A company with no careers page gets `"Company" careers jobs`, and Pathfinder takes the first job board link or the company's own careers page. A company whose careers page shows nothing readable gets a search on the job board sites. A board is only taken if it belongs to that company, so a search for "Bolt" can't attach some other company's board.
3. **Read right away.** Whatever is found is read in the same run, and the company isn't searched for again. If a newly found careers page turns out unreadable, its board is searched for on the next run. A company where nothing is found is tried again after 60 days.

**Companies → Finding new companies** lists the companies still without a readable board, and why. When a careers page is built on a system Pathfinder can't read yet (Jobvite, SuccessFactors, Taleo, Phenom and others), it's named there. **Find job boards** at the top of **Companies** looks them all up at once, up to your monthly search limit. **Remove these companies** takes them all out of your company list, except any with a job in your tracker. They're saved to `companies_removed.csv` first, so any of them can be added back.

### Open company lists

Most jobs you see on LinkedIn were posted there by the company's own job board (Greenhouse, Ashby, Lever and so on). When Pathfinder misses one, it's almost always because it isn't watching that company yet. So besides web search, Pathfinder works through a public list of about 15,000 companies' job boards ([jayraj0975/public-ats-job-feeds](https://github.com/jayraj0975/public-ats-job-feeds), checked live by its author): Greenhouse, Ashby, Lever, BambooHR and Breezy boards.

Each run reads the next 1,000 boards once and adds a company only if it has an open job with one of your titles in one of your regions. The rest are looked at again after 60 days, since hiring moves. The list is downloaded once a week to `open_company_list.json`. No key is needed. **Companies** shows how far through the list you are. Change the batch size or turn it off under **Settings → Finding companies → Open company lists**. The list's data comes from the Open Jobs registry and the moonie0201 ATS Directory (both CC0) and Deriverge's companies-using-Ashby data (CC BY 4.0).


## Your company list

About 970 companies to start, in `my_companies.csv` (yours, made from the shared `companies.csv`). Add more in **Companies → Add companies** by pasting any job link, or by importing a spreadsheet with a Company column. Each company gets a 0 to 100 "worth applying" score from its stock, growth, funding and recent layoffs.

<details>
<summary>What the columns mean</summary>
<br>

| Column | Meaning |
|---|---|
| `priority`, `region`, `hubs` | Sort order, its region and every place it has offices |
| `board`, `slug` | Its job board (`greenhouse`, `ashby`, `lever`, `workday`, `smartrecruiters`, `workable`, `gem`, `bamboohr`, `breezy`, `rippling`, `auto` to detect it, or `website`) and its ID there |
| `careers_url`, `domain` | Its careers page and email domain |
| `type`, `ticker`, `stage`, `last_raise`, `layoffs_12m` | Used for the score |
| `enabled` | `no` stops watching it without deleting the row |
| `score`, `tier`, `status`, `verified` | Filled in for you. `score` is the **company signal**: a rough 0 to 100 read of public facts (share price, revenue growth, margin and size for public companies; funding stage and last raise for private ones; lower after layoffs). It is not advice on whether to apply. |

Board IDs by hand: `job-boards.greenhouse.io/acme` is greenhouse `acme`, `jobs.lever.co/acme` is lever `acme`, `jobs.gem.com/acme` is gem `acme`, `ats.rippling.com/acme/jobs` is rippling `acme`, `acme.bamboohr.com` is bamboohr `acme`, `acme.breezy.hr` is breezy `acme`, and for Workday paste the whole careers URL. Not sure? Use `auto`: a careers page that links to any of these is recognised. Gem, BambooHR, Breezy and Rippling names are guessed only for companies whose board is set to them, to keep requests low.

</details>

**Big employers.** Amazon, Oracle Recruiting, Eightfold (Microsoft and others), iCIMS and ADP Workforce Now are read through their own job search. When a careers page is only a landing page, Pathfinder follows its **Search jobs** link one step to where the jobs are listed. When a page shows no jobs (its list needs JavaScript), Pathfinder reads the site's sitemap, which big employers keep so search engines can find every job page, and reads the standard job details on those pages. Everything stays within what the site's robots.txt allows. A page that still shows nothing is labelled with the job system it runs on (Phenom, SuccessFactors, Radancy, Avature and others), on the company and in the **companies with no job board** list. A few sites (Google, Apple, Meta) still can't be read and show **Nothing readable**.

## Running by itself

By default, Pathfinder runs only while its window is open, and closing the window quits it. While it's open, it also checks at the times under **Settings → Runs and alerts** (8:00, 12:00, 16:00 and 20:00 to start).

After the first full scan, Pathfinder can catch up on the most recent missed time if it was within the last 12 hours. The times follow your local clock: a time skipped by the spring clock change is skipped, and a time repeated in the fall is scheduled only at its first occurrence. A re-filter, a single-company check, or a stopped scan does not satisfy a scheduled check. If a scheduled scan stops or fails, Pathfinder waits at least five minutes before retrying that same slot.

Want it checking after you close the window? Turn on **Keep running after closing**, then reopen Pathfinder to enable its Windows tray icon. **Start when you sign in** is a separate choice, off by default. On Windows and Linux it opens Pathfinder at sign-in; it stays hidden only when the Windows tray is enabled and available. On macOS, sign-in startup is not offered.

## Updates

When a new version is on GitHub, **New version ready** appears at the top right of the app, with what changed. **Update now** downloads it, installs anything new it needs, and reopens Pathfinder on it. **Settings → Updates** shows your version and has **Check for updates**.

After an update, Pathfinder opens with a short note on what's new. Versions are numbered, and each one is also a [release on GitHub](https://github.com/PDixant/findJobApplications/releases).

**Run now** checks first. If GitHub has a newer version, it lists what changed since yours and asks: **Update, then run** installs it, reopens Pathfinder and starts the run by itself, or **Run this version** runs as you are (and doesn't ask again about that version until Pathfinder reopens). Offline, or if GitHub takes more than 10 seconds to answer, the run just starts. Scheduled runs never stop to ask.

| How you got Pathfinder | How it updates |
|---|---|
| `git clone` | Fast-forwards to the reviewed commit. If you changed code yourself, it stops and tells you which files. Staged changes and deleted files are left for Git. |
| Download ZIP | Downloads that reviewed commit, checks every file against GitHub's manifest, and can restore the folder if replacement is interrupted. |
| Windows installer or portable app | Shows the release notes only. In-app installation stays unavailable until a Windows installer and portable archive can be verified; use the source install instead. |

Your settings, company list, jobs and keys are never touched. If Pathfinder cannot open after a downloaded-folder update, restore the interrupted replacement without importing the app:

```bash
python jobwatcher/update_archive.py
```

If that file was itself being replaced, run the backup copy instead: `python .jobwatcher-update/old/jobwatcher/update_archive.py`.

---

## AI help (Claude, Gemini, OpenAI, or free Ollama)

**Free path:** install [Ollama](https://ollama.com/download) ([getting started](https://github.com/ollama/ollama/blob/main/docs/README.md), [models with tools](https://ollama.com/search?c=tools), [API](https://github.com/ollama/ollama/blob/main/docs/api.md)). Pull any tool-capable model you want, set that exact tag under **Settings → AI help → Model**, then **Settings → Keys → Set active (Ollama)**. No API key; Convert and fit stay on your machine.

**Cloud path:** save Anthropic, Gemini, or OpenAI under **Settings → Keys** and **Set active**. Each cloud use sends one posting plus your resume and `about_me.md` to that provider, and never more than your monthly limit (300 by default).

- **Fit scores.** The active AI marks each requirement **Have it**, **Partly** or **Missing**, and gives a verdict: **Apply**, **Stretch** (one gap you can bridge) or **Skip**. New matches are scored after each run.
- **Tailored resumes.** Upload your LaTeX resume (`.tex`) under **Settings → Which jobs** (and your own rules as `resume_rules.md`, starting from `resume_rules.example.md`). **Convert** keeps the uploaded page count and bullet wording, and only retargets headline and skill keywords for that posting. A 2-page upload stays 2 pages. The saved `.tex` starts with a `% Pathfinder convert:` comment naming the provider and model. With [MiKTeX](https://miktex.org) or [Tectonic](https://tectonic-typesetting.github.io) installed you get a PDF too, and Outreach attaches it.

## The fine print

Read from each posting, on your computer. Pay has its own column in **Jobs**; the rest sits on the quiet line under each title, and anything that could rule a job out carries a warning sign:

| You'll see | Means |
|---|---|
| **Pay** | The pay range, in CAD for Canadian jobs and USD otherwise |
| **Remote / Hybrid / On-site** | From the title, location and description |
| **7+ yrs** | Years of experience asked for (with a warning sign when it's more than yours) |
| **No visa sponsorship**, **Security clearance**, **Citizens only** | Work permit limits |
| **Relocation help** | Relocation offered |
| **Reposted**, **Open 60 days** | Posted before, or up for a long time |

Filter by them in **Jobs** with **Fit**, and under **More** with **Where you work** and **Only**.

## People you know

1. On LinkedIn: **Settings → Data privacy → Get a copy of your data**, pick **Connections**. LinkedIn emails you `Connections.csv` within about 10 minutes.
2. In Pathfinder: **Settings → Claude and email → People you know → Import Connections.csv**.

Every match then shows how many people you know there, with their names in the match's details. The list stays on your computer.

## Recruiter emails

Applying and then writing to a recruiter usually gets more attention than applying alone.

**From Jobs, about one match:** the **Recruiter** column has two buttons once someone has been found.

- **Copy** puts their email address on your clipboard.
- **The envelope** opens the Message window. Pick a person, then **Write it myself** for a short email to start from, or **Write with Claude**. Edit it, **Open in mail app**, and press **I sent it** once you've sent it.
- **Find** means nobody has been looked up there yet. It uses one Hunter credit, or none if Hunter knows nobody.

**What it finds without Hunter:**

- **An address in the posting.** Few postings have one that's meant for applicants, and it's often a shared inbox such as careers@. Pathfinder leaves out accommodation and privacy inboxes, and addresses that only appear in a scam warning.
- **Someone you found yourself,** for example on LinkedIn. In the Message window, press **Work out their email from their name**. If Pathfinder knows how that company writes its addresses, it uses that. Otherwise it says the address is a guess: **Check it** asks Hunter, for half a credit. Some companies accept mail to any address, so even a check can't always tell.

The address is built on the company's website. Pathfinder works that out from your company list and the company's own postings, and you can add or change it in the same window.

**For several at once,** tick the jobs you want. A bar shows how many companies need looking up and how many credits that takes.

1. **Find recruiters** looks up everyone you ticked while you keep browsing. It costs the same as one at a time, one credit for each company, but takes one press.
2. **Draft emails** starts one email for each company where someone was found, then opens **Outreach** so you can edit and send each one yourself. It skips people you already wrote to or have a draft for.

With nothing ticked, Pathfinder offers to tick your best recent matches: as many as fits today's share of the credits you have left this month.

**To have recruiters ready after each run without picking,** turn on **Settings → Claude and email → Find recruiters after each run**. Pathfinder looks up your best matches from the last three days in the background, one lookup per company, and keeps each answer for 60 days. Your matches are ready to browse right away: **Looking** in the Recruiter column turns into the buttons as each one is found. It splits the Hunter credits you have left over the days left in the month, so a busy day can't use them all. With 50 a month, that's two to four companies on most days. Use **Find** for any others.

Many job boards don't give the company's web address, so Hunter goes by its name. The Message window says when it did: check the email address belongs to the right company.

**From Outreach, for a whole company:**

1. Set **Outreach** to **Email** on a job, then open **Outreach**.
2. **Find people** finds a recruiter and an engineering lead (one [Hunter](https://hunter.io) credit).
3. **Write drafts with Claude** writes short emails from your `about_me.md` and resume, never inventing anything.
4. Edit, then **Open in mail app** (resume attached) or **Gmail draft**. Press **I sent it** after sending, and Pathfinder reminds you to follow up.

> [!NOTE]
> Nothing is ever sent for you. Fill in `about_me.md` first (copy `about_me.example.md`), and upload your resume under **Settings → Which jobs**.

## Analytics

**Analytics**, under Manage, charts what Pathfinder knows, for the last 14, 30 or 90 days. Everything is counted from files on your computer.

- **Your matches:** new matches a day; open matches by Match score, by place and by level; which list their companies came from (yours, web search or the open company list); and the companies with the most Good or Strong matches. A job posted several times counts once.
- **What you did:** from match to opened, applied, interviewing and offer, and the postings you opened each day. Opened counts postings opened from Pathfinder; the rest come from the status you set.
- **Runs and job boards:** postings first seen each day; what happened to each company on the last run; and, for your last 20 runs, new matches, new postings, minutes and boards paused because a site asked Pathfinder to slow down.

How each web search is doing is on **Companies → Finding new companies**: per search, the companies it added, how many are readable, their matches, Good or Strong matches, and how many you opened and applied to.

## Pipeline and follow-ups

Select **Apply** on a match you've already applied to. Pathfinder records the status; it never submits the application. The match moves to **Jobs → Applied**, where it stays visible through interviews, offers, and rejections, even when the posting closes. Use the arrow beside the status for other changes, or drag a card between columns on **Pipeline**. **Time to follow up** lists applications and emails with no reply after a few days; **I followed up** resets the clock.

## Phone alerts

1. Install the free [ntfy](https://ntfy.sh) app on your phone.
2. In Pathfinder: **Settings → Runs and alerts → Make me a private topic**.
3. In ntfy, tap **+** and subscribe to that topic. **Send a test alert** to check.

New matches arrive with the company, title, region and a link, nothing else about you. When a run adds companies (from search, the open company list or a board lookup), one alert lists them; you also get it as a notification on your computer. Turn that off with **Tell me when a run adds companies** under **Settings → Runs and alerts**.

> [!WARNING]
> Anyone who knows your topic name can read your alerts. Use the long random topic Pathfinder makes, keep it out of screenshots and bug reports, and make a new one (and subscribe to it) if it ever gets out.

---

## What leaves your computer

Pathfinder has no server or account of its own: your settings, jobs, tracker, resumes and contacts are files on your computer. These are the only places it sends anything, and every one except the job boards and update checks is off until you add its key.

| Service | When | What it receives | Needed? |
|---|---|---|---|
| **Job boards and careers sites** (Greenhouse, Lever, Ashby, Workday, companies' own sites and others) | Every run | Ordinary requests for their public job listings. Nothing about you. | Yes, this is how it finds jobs |
| **[Anthropic](https://www.anthropic.com/legal/privacy)** (Claude) | When you ask for a fit score, a tailored resume or email drafts, and after a run if **score new matches** is on | The posting's text and your `about_me.md`. Fit scores and drafts also get `resume.pdf`; tailoring gets `resume.tex` and `resume_rules.md`. Drafts also get each contact's name, email and role, and your earlier email when following up. | Optional |
| **Serper**, **Brave** or **SerpApi** (whichever key you add) | Finding new companies, within your monthly query limit, and **Find career pages** | Search phrases built from your job titles and places, or a company's name. Serper also gets back the hidden Google links it returned, to look up their real addresses | Optional |
| **[Hunter](https://hunter.io)** | Finding people from **Jobs** or **Outreach**, checking an address, and after a run if **Find recruiters after each run** is on | A company's name or web address, and the email addresses being checked | Optional |
| **Gmail** | Only when you press **Gmail draft** | That email and its attached resume, saved to your own Drafts folder | Optional |
| **[ntfy](https://ntfy.sh)** | When a run finds new matches or adds companies, if you set a topic | Each new match's company, title, region and link; the names of added companies | Optional |
| **Yahoo Finance** (through `yfinance`) | **Refresh signals**, about once a week | The stock tickers in your company list | Optional extra |
| **GitHub** | A few times a day, when you update, and once a week for the open company list | A request for the newest version or the list. Nothing about you. | Built in |
| **Local usage log** (this computer) | While **Keep a local usage log** is on in **Settings → Privacy & Usage** (default on) | Allowlisted product events only (screen names, status enums, count buckets). Never résumé text, about-me notes, job descriptions, company names, URLs or keys. You can Preview, Export or Clear history anytime. | Built in; stays on this computer |
| **[Amplitude](https://amplitude.com)** (product analytics) | Only if you turn on **Share weekly summary** (default off). Cloud upload is not active yet; when it is, it uses your optional `AMPLITUDE_API_KEY` | The same allowlisted counts and enums as the weekly preview JSON, plus an anonymous install id you can reset. Never résumé, job text, company names, URLs or keys. | Optional; opt-in |

Each provider keeps and handles what it receives under its own terms; read them before you add its key. Pathfinder asks before the first manual Claude action. Automatic scoring needs separate permission in **Settings, Claude and email**. Follow-up drafts include the previous email's subject and body. Fit, tailoring and drafting share the monthly request limit; attempted requests count even when the response is lost or fails.

## Where your keys are kept

Keys go into your computer's own password store, under the name **Job Watcher** (the app's first name, kept so older keys are still found):

| Computer | Password store |
|---|---|
| Windows | Credential Manager (**Windows Credentials**) |
| Mac | Keychain Access (login keychain) |
| Linux | Your desktop's keyring through Secret Service: GNOME Keyring or KDE Wallet |

If a computer has no password store (some Linux setups, like a server with no desktop), Pathfinder says so and asks before saving a key in `.env`, a plain text file that only your user account can read. `.env` is never shared in git. Keys typed into a terminal session as environment variables are used first and never saved.

## Staying safe

- **Only public websites.** Pathfinder reads careers pages only over `http` or `https`, and never on this computer or a private network (addresses like `localhost`, `192.168.x.x` or `10.x.x.x`). Every redirect and the address it finally connects to are checked too, and each page is capped in size. A company whose page breaks these rules shows why on the **Companies** screen.
- **Checked updates.** A source update must be the revision you reviewed. Downloaded files are checked against that commit's manifest, and personal files are not replaced. The Windows installer is not downloaded from the app until its artifacts can be verified.
- **Job postings are text, not instructions.** Claude is told to treat each posting as untrusted text to read. A tailored resume is never turned into a PDF if Claude added commands that would read your files or run programs, and LaTeX runs with those commands turned off.

---

## Commands

After installing, `pathfinder` works in any terminal. `jobwatcher`, the app's first name, is the same command and still works.

| Command | What it does |
|---|---|
| `pathfinder` | Open the app (or bring it to the front) |
| `pathfinder --browser` | Open it in your web browser |
| `pathfinder run` | A run in the terminal |
| `pathfinder run --refilter` | Re-apply your filters to saved postings, without asking any website |
| `pathfinder run --since-last-check` | Only what's new since you last looked (`--hours 72` for a fixed window) |
| `pathfinder run --search` | Search for new companies now (`--look-back week` to look further back) |
| `pathfinder run --add <link>` | Watch a company from any job link |
| `pathfinder run --import list.xlsx` | Add the companies in a spreadsheet |
| `pathfinder run --find-career-pages` | Find job boards for every company with none (the open list, then a search each) |
| `pathfinder run --show-config` | Explain your settings in plain words |
| `pathfinder outreach` | Prepare recruiter emails from the terminal |
| `pathfinder folder` | Open the folder with your settings and data |

`python job_watcher.py` and `python outreach.py` take the same options.

## Your files

Your own files are listed in `.gitignore`, so they never reach GitHub and updates never change them.

| File | What it is | Shared in git? |
|---|---|---|
| `config.toml`, `companies.csv` | The starting settings and company list everyone shares | Yes |
| `my_settings.toml`, `my_companies.csv` | **Your** settings and company list | No |
| `.env` | Keys, only if your computer has no password store, or you keep them in a file yourself | No |
| `about_me.md`, `resume/`, `resume_rules.md`, `resumes/` | You, your resumes and your tailoring rules | No |
| `outreach/` | Email drafts and the contacts cache | No |
| `postings.db`, `job_tracker.xlsx`, `all_postings.csv`, `job_watcher_state.json`, `job_watcher.log`, `open_company_list.json` | Saved postings, your tracker, run history and the log | No |

> [!NOTE]
> `job_tracker.xlsx` is a read-only copy of your matches for Excel. Edit statuses and notes in the app.

## Opening the app

| Do this | What you see |
|---|---|
| Click **Pathfinder** on the Desktop, in the Start menu or at the top of the Pathfinder folder | Just the app window |
| Type `pathfinder` in any terminal | The app window, with its log in the terminal |

Moved or renamed the folder? Double-click **Install Pathfinder** again so the shortcuts follow. **Uninstall Pathfinder** removes the shortcuts and the command, and keeps your data.

## The Windows installer

Pathfinder is shared as source: **Install Pathfinder** sets it up, installing Python if needed, and nothing is downloaded as an `.exe`. For anyone who wants a standalone build anyway, `packaging/` can make one on Windows (no Python needed to run it):

```bash
pip install -e ".[app]" pyinstaller
pyinstaller --noconfirm packaging/pathfinder.spec   # dist/Pathfinder/Pathfinder.exe
iscc packaging\pathfinder.iss                       # optional installer, with Inno Setup 6
```

These builds aren't code-signed, so Windows SmartScreen warns about them. GitHub releases contain the source and its notes. `.github/workflows/windows-candidates.yml` can build an installer and portable ZIP as a CI candidate; that workflow cannot publish a release, and Pathfinder does not install either file automatically.

**Smart App Control** (Windows 11) can also block unsigned helper `.exe` files under `.venv\\Scripts`. The Start menu and Desktop shortcuts therefore open `pythonw.exe` with `app.py` instead of `jobwatcher-app.exe`. A `git pull` alone does **not** rewrite those shortcuts — double-click **Install Pathfinder** again after updating so the Start menu, Desktop, and folder shortcuts are replaced and checked.

## For developers

- **Code:** the `jobwatcher` package. `runner` does a run, `boards` and `systems` read job boards, `filters` and `signals` decide matches, `server` is the app's API (on 127.0.0.1 only, with a per-launch token), `desktop` opens the window and `updates` handles updates.
- **Packages:** `pyproject.toml` is the one list. `requirements.txt` has only what a run needs, `requirements-app.txt` adds the desktop app, `requirements-extras.txt` the optional stock metrics and pop-ups, and `requirements-dev.txt` the tests.
- **Data folder:** `JOBWATCHER_HOME` overrides it. By default it's the source folder, or `%APPDATA%\JobWatcher` for an installed copy.
- **Checks on GitHub:** `.github/workflows/tests.yml` runs the tests on Windows, macOS and Linux with Python 3.10 and 3.12, then scans the history with Gitleaks. The Windows candidate workflow is separate and does not run the installer against user data.
- **Releases:** a new version merged into `main` can become a source release after the tests for that commit pass, with notes from `CHANGELOG.md`. An older or already published version is not published again, and no Windows executable is attached. [CONTRIBUTING](../CONTRIBUTING.md#say-what-changed) says how to number a change.
- **Tests** use fake job boards, a fake search service and a fake Claude, so they make no outside requests:

  ```bash
  pip install -r requirements-dev.txt
  python -m pytest -q tests
  ```

- **Design:** the interface follows [Kanso](design/README.md) ([PDF](design/Kanso-Design-Language.pdf)), with [Sandhyā](design/README.md#sandhyā) ([PDF](design/Sandhya-Design-Language.pdf)) and Mridul Sharma's [Utthāna](design/README.md#utthāna) as themes. The tokens are CSS custom properties at the top of `ui/src/styles.css`, and the shared pieces are in `ui/src/components/bits.tsx`. Use only those values; where the PDF is silent, follow its ten principles and note the choice in `docs/design/README.md`.
- **Interface:** React and TypeScript in `ui/` (Node 20+):

  ```bash
  cd ui
  npm install
  npm run dev       # and in another terminal: python app.py --dev
  npm run build     # writes jobwatcher/ui_dist; commit it with your change
  ```
