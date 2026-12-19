# Changelog

What changed in Pathfinder, newest first, in plain words. The full detail is in the
[commit history](https://github.com/PDixant/findJobApplications/commits/main).

Versions 1.1.0 to 1.7.0 were numbered afterwards: until 1.8.0, every version called itself 1.0.0.

## 1.9.17 (2026-12-19): Convert keeps page count

**Changed**

- **Convert** no longer asks the model to squeeze a resume onto one page or rewrite bullets. It keeps the uploaded page count, sections and bullet wording, and only retargets headline and skill keywords already on the resume.
- Saved converted `.tex` files start with `% Pathfinder convert: provider=… model=…` so you can see which model wrote them. The job panel shows the same.
- Ollama Convert uses the native `/api/chat` API with a 32k context so a 2-page `.tex` is not truncated. The OpenAI-compatible `/v1` path ignored that setting and stayed at 4k.
- If Convert drops or rewrites bullets, Pathfinder asks the model once more to copy the upload and only retarget headline and skills.
- Convert asks the model for exact find/replace keyword edits instead of a full-file rewrite, so a 2-page upload stays 2 pages. If the model still rewrites the resume, Pathfinder keeps the upload.

## 1.9.16 (2026-12-18): Best match, Settings Copy, Ollama LaTeX

**Fixed**

- **Best match** on Jobs sorts by Match again. Tables were keeping newest-first order after the TanStack Table v9 upgrade.
- **Settings** has **Copy** on each field again (lists copy as CSV). **Copy TOML** stays in the header.
- **Ollama Convert** accepts a `.tex` even when the model left LaTeX backslashes unescaped in the tool JSON, or put the file in the reply text.

## 1.9.15 (2026-12-18): Auto Model + Convert survives leaving Jobs

**Added**

- **Set active** under Keys also sets **Model** for that provider (cloud default, or a tag already pulled in Ollama). Test on Ollama lists pulled models and can save the pick; a dropdown appears when tags are found.
- **Convert keeps running** if you leave Jobs (top bar progress stays); coming back shows the same in-progress convert.

**Fixed**

- Help text points at **Claude and email → Model** instead of a missing “AI help” tab.

## 1.9.14 (2026-12-18): Overleaf XeLaTeX tip for Convert

**Fixed**

- **Overleaf** ignores `% !TEX program` comments. Convert now leaves a comment that says **Menu → Compiler → XeLaTeX**, returns an `overleaf` tip on Convert, and the toast shows it when the `.tex` needs Xe/Lua.
- Resumes that use `\ifPDFTeX` / fontspec dual-engine blocks still count as pdfLaTeX-capable; Convert asks the model to keep that block so Overleaf's default pdfLaTeX keeps working.
- **Ollama default model is `qwen2.5`** (more reliable tool calls than `llama3.1` for Convert). If a model answers without tools, the toast says to pull/set `qwen2.5`, `llama3.2`, or `mistral-nemo`.

## 1.9.13 (2026-12-18): Convert progress in the top bar

**Added**

- **Convert shows the same top-bar progress line as a job pull** (sweeping fill + chip with company / N of M and a soft percent). The notice on Jobs still has a progress bar while a resume is converting.

## 1.9.12 (2026-12-18): Current Claude and Gemini defaults + Ollama install links

**Fixed**

- **Gemini Convert/fit** no longer calls shut-down `gemini-2.0-flash` (404). Default is `gemini-3.6-flash`; other retired 1.5/2.0 ids in Settings → Model are upgraded too.
- **Claude** keeps default `claude-sonnet-5-5` (current Sonnet). Retired ids still in Settings → Model (Sonnet 4.5 / Claude 3.x, etc.) are upgraded to that default. Messages API version header updated for Sonnet 5.5.

**Added**

- **Ollama install docs in-app** (and README / GUIDE): links to [ollama.com/download](https://ollama.com/download), getting started, tool-capable models, and API docs so free local Convert is obvious. Any tool-capable model tag works under **AI help → Model**.

## 1.9.11 (2026-12-18): Convert uses the active AI (incl. Ollama)

**Added**

- **Convert and fit scores use the active AI** (Anthropic, Gemini, OpenAI, or local **Ollama**). Save a cloud key under Keys and Set active, or Set active Ollama with no key. Gemini returns the `.tex` as raw text in a tool call (not a Google Doc link).
- **Ollama** talks to the local OpenAI-compatible API (`ai.ollama_base`, default `http://127.0.0.1:11434/v1`). Default model `llama3.1` (tool-capable). Test connection from the AI tray.

## 1.9.10 (2026-12-18): AI tray, Set active, Remove button

**Added**

- **AI providers tray** under Settings → Keys: Anthropic, Gemini, and OpenAI together, with **Set active** for which one Pathfinder should use.
- **Remove** is a normal button on every saved key (including ones that came from the environment).

**Changed**

- Active AI provider is saved in settings (`ai.active_ai`).

## 1.9.9 (2026-12-18): More AI keys under Keys

**Added**

- **Gemini and OpenAI API keys** under Settings → Keys, alongside Anthropic. Save and Test them so you are not limited to one AI vendor. Convert still uses Claude until another provider is wired.

## 1.9.8 (2026-12-18): Convert uses XeLaTeX for fontspec

**Fixed**

- **Converted resumes that use fontspec / Mona Sans build with XeLaTeX or LuaLaTeX**, not pdflatex. Pathfinder also writes a `% !TEX program = xelatex` hint for Overleaf, and says clearly when only the wrong engine is installed.

## 1.9.7 (2026-12-18): Resume Open opens the folder

**Changed**

- **Resume column Open** opens the folder that holds the converted resume, not the `.tex` file.
- **Open and Convert again** are separated in the Resume column so they read as two actions.

## 1.9.6 (2026-12-18): Convert resume progress

**Added**

- **Progress while converting a resume**, with a sweep on the Jobs list and in the job details. Batch convert shows which one is running.
- **Open the converted resume** from the Resume column, from the success toast (Open PDF or Open resume), and from job details (path, Open PDF, Open .tex, Show in folder).

## 1.9.5 (2026-12-18): Search in Settings

**Added**

- **Search in Settings.** Find a setting by name, section, or help text. Matching tabs show a count, and Pathfinder opens the first tab that has a hit.

## 1.9.4 (2026-12-18): Start menu after Smart App Control fix

**Fixed**

- **A git pull alone does not fix a Start menu or Desktop shortcut blocked by Smart App Control.** Double-click **Install Pathfinder** again after updating. Install now replaces those shortcuts and checks they open `pythonw` with `app.py`, not `jobwatcher-app.exe`. If Pathfinder opens another way (for example from a terminal), it repairs the same shortcuts on start.

## 1.9.3 (2026-12-18): Resume gap list (beta)

**Added**

- **Resume gap list (beta).** Off by default. Under Settings → Which jobs, turn on **Resume gap list (beta)**. Opening a job then lists skills the posting asks for as have, partial, missing, or optional wish, from your local skill list and resume text only — no Claude call. Match scores are unchanged.

## 1.9.2 (2026-12-18): Check on Google

**Added**

- **Check on Google.** Jobs, Found on Google lists the searches saved in your settings. Open one, or several, in your browser. A `manual_checks` list in my_settings.toml replaces the searches Pathfinder builds. Those checks are not sent to the search service.

## 1.9.1 (2026-12-18): Help is in the side menu again

**Fixed**

- **Report a problem, Suggest a feature, and Support Pathfinder are in the side menu again**, under Help. **?** in the top bar still opens the same three.
- **A New match older than two days becomes Old.** Your last run's New matches stay New for 24 hours after you open them, even when that run's dates are already older. The Jobs note about opened jobs still marked New is gone.

## 1.9.0 (2026-12-18): Screens that use the window

**Changed**

- **Today, Settings, and Activity fill the window**, the same way Jobs does. Margins shrink with the window, and the columns stack when it gets narrow.
- **Run now and Help sit in the top bar.** **Run now** is a compact control, with other ways to run beside it, and it still starts, shows progress, and stops a run. **?** opens Report a problem, Suggest a feature, and Support Pathfinder. The forms are the same.
- **Pipeline opens on the board.** Empty lanes stay narrow, so the stages that have applications keep the room.
- **Analytics shows Good or Strong yield**, how many of a company's matches are actually strong, not only how many it has.
- **Settings keeps the core skills in front**, with one **Copy TOML**. The save bar holds the page until you save or choose to leave. Leaving with unsaved changes asks in Pathfinder's own dialog. Removing a skill waits until that save, then one note lists what was dropped, with Undo.
- **Outreach hides skipped roles**, and picking a contact stays quiet.
- **The Applied and Skipped pills are the toggles.** Each stays on the row. Click it, or press A or S, to put the job back to New. The other hover control stays off that row. On a New job, Applied and Skip still appear when you hover or focus. Interviewing, Offer, and Rejected still change through **Move**.
- **On is green.** Checked boxes, switches that are on, selected skills, and filters you have set use the theme's green.

## 1.8.2 (2026-12-18): Safer saves and reliability

**Added**

- **Applied has its own Jobs tab.** Select **Apply** to record an application, or use the arrow for other statuses. Your applications stay visible when listings close.

**Changed**

- **Jobs defaults to the last five days.** Choose **Any time** to look further back. The default disk cleanup trims untracked posting data after five days without removing your application history.
- **Automatic Claude scoring needs its own permission** in Settings, Claude and email. Manual Claude actions ask again to explain what follow-up drafts share. The monthly request limit now includes drafts.

**Fixed**

- **Views open before the first scan.** All Saved Postings, Found on Google, and Analytics start out empty instead of failing.
- **Company edits stay queued** if Pathfinder can't replace the company list, such as when it is open in Excel.
- **Gmail checks verify the mail server** before sending your app password.
- **Drafts only attach approved resume PDFs.** Pathfinder checks imported drafts before opening or uploading them.
- **Incomplete ADP results don't close unseen jobs.**
- **Spreadsheet exports keep job and company text as text.**
- **Failed package updates can retry.** Pathfinder also leaves staged Git changes and deleted files alone and won't update during a scan.
- **An update installs the revision you reviewed.** A downloaded copy checks GitHub's file list before replacing files and can restore an interrupted replacement. Windows installer and portable updates stay manual until those downloads can be verified.

## 1.8.1 (2026-12-17): Runs that don't wait for slow sites

**Changed**

- **Slow careers sites no longer hold up a run.** A site gets 10 seconds to answer instead of 25, and one that stays
  silent twice isn't asked again that run.
- **A careers site that asks for a long pause is left for the next run.** Pathfinder used to wait up to 5 minutes for it.
  Job pages it had already read are kept.
- **Companies that give nothing are tried once a day**, not every run: ones with no job board found, or with nothing
  Pathfinder can read. Checking one yourself, or changing it in your company list, tries it right away.

## 1.8.0 (2026-12-17): Updates you can read

**Added**

- **Updates say what's new in plain words**, version by version, instead of listing messages written for developers.
- **You can follow an update as it happens**: what Pathfinder is doing, and whether opening again will take longer than usual.
- **A What's new note** after an update, so you know it worked and what to try.
- **A run says who it's waiting for** when the last few companies are slow to answer, so it never looks stuck.
- **Every version is a release on GitHub**, with the same notes.

**Fixed**

- **The version number goes up.** It had said 1.0.0 since November, whatever was new.

## 1.7.0 (2026-12-17): Fewer, fuller web searches

**Added**

- **All results** (Settings, Finding companies) keeps reading Google's result pages while they still find companies you
  don't have, up to 10 pages a search and 40 queries a run.
- A search of your own that's too long to be read in full now says so, in Settings and in the log.

**Changed**

- **More titles fit in each search**, so the same titles and job sites take about half as many searches. Google reads 32
  words and silently ignores the rest, but `OR` doesn't count, and Pathfinder used to count it.
- A result page that comes back one or two short no longer ends a search early.
- Built searches fit Brave's own limits when you search with Brave.

## 1.6.0 (2026-12-17): See new matches while a run is still going

**Added**

- **New matches show up during a run**, about every 10 seconds. Open them, mark them Applied or copy a recruiter's email
  while the rest is being read. Today lists them under "Found so far in this run".

**Changed**

- **Every job site has its own queue.** Workday needs a pause between requests, and used to hold up all the other sites.
- **Workday is asked only for jobs in your countries** when a company's site has a filter for it. If the filter doesn't
  clearly cover every job, or one of your places isn't one Pathfinder knows the country of, everything is read as before.
- What a run reads is saved in batches instead of once per company.

## 1.5.1 (2026-12-17): Stopping a run stops it

**Fixed**

- **Cancel run** now takes effect at once, in every step. Web searches used to carry on to the last one, using your
  search credits, and job boards finished all their pages and waits first. Only saving what was found is left.
- A board that was part way through is read again next run, so none of its jobs are marked as taken down by mistake.
- Turning Google's hidden links back can no longer hold up a run: a slow answer is dropped after 10 seconds, and a run
  spends about a minute on it at most. The log says how long web searches took.

## 1.5.0 (2026-12-17): A faster start, and updates without git trouble

**Changed**

- **Updating no longer stops because files changed.** Documents and pictures that another program touched, and files from
  another version of Pathfinder, are simply replaced. If program files were edited, Pathfinder asks once, saves copies of
  yours in a folder ending in `.your-edits`, and updates. No git commands needed.
- **Jobs load much faster when you open Pathfinder.** What's read from each job description is kept between launches, and
  matching your resume's skills takes a fraction of the time.
- **Today shows your latest matches straight away**, without waiting for every job description to be read.
- Anything still loading now says so.

**Fixed**

- **Report a problem** opened an empty GitHub issue. What you wrote, your version and the log are now in it.
- **Suggest a feature** led to a page that didn't exist. It now opens a GitHub issue with your idea filled in.
- A log message that repeats is included once with a count, so the useful lines fit.

## 1.4.1 (2026-12-16): Updating keeps your places

**Fixed**

- On Windows, an update could replace your places (Settings, Which jobs) with the shared ones after `config.toml` had
  changed in any way, because "Montréal" was misread as an edit. If yours look different, check Settings. An older or newer
  `config.toml` from Pathfinder itself is no longer taken for something you typed.

## 1.4.0 (2026-12-16): Recruiters on the Jobs page

**Added**

- **A Recruiter column** on Jobs: copy a recruiter's email, or press the envelope to write to them about that job. If
  nobody has been looked up yet, **Find** does it with one Hunter credit.
- **Emails from the job posting, free:** when a posting gives an address to write to, even one written like
  `jane [at] acme [dot] com`, it shows in the Recruiter column straight away. Accommodation inboxes, privacy inboxes and
  addresses in scam warnings are left out.
- **Someone you found yourself:** type a name, and Pathfinder works out their likely address from how the company writes
  its other addresses. It says when it's only a guess, and you can check it with Hunter for half a credit.
- **Better Hunter matches:** Pathfinder works out a company's website from what it has already saved, and you can add or
  correct it. It also skips a paid second search when Hunter has nobody left to find.
- **Pick who to look up:** tick jobs, see how many Hunter credits it takes, and look them all up together. Pathfinder can
  tick your best recent matches for you. Then draft an email to everyone found, and review and send each one yourself.
- **The Message window:** pick who to write to, start from a short email Pathfinder fills in or have Claude write it, edit
  it, then open it in your own mail app. Nothing is sent for you.
- **Find recruiters after each run** (Settings, Claude and email), off until you turn it on. After a run, Pathfinder looks
  up your best new matches in the background, one lookup per company, and spreads your Hunter credits over the month.
  Jobs shows which ones it's still looking up, and you can keep browsing while it works.

## 1.3.0 (2026-12-16): Two more design languages

**Added**

- **Sandhyā**, by Dixant Patel, as a theme under Settings, Appearance: cool mist and ember in the light, warm night and
  amber in the dark, with its own typeface, corners and motion. The [PDF](docs/design/Sandhya-Design-Language.pdf) and
  [how it's used](docs/design/README.md#sandhyā) are in the repo.
- **Utthāna**, by [Mridul Sharma](https://www.linkedin.com/in/mridulsharma9/), as a theme with his permission: warm
  paper and purple in the light, midnight blue and lilac in the dark. The design is his and isn't covered by the MIT license.
- Pathfinder still opens in Kanso until you change it.

**Changed**

- The READMEs now cover resume matching, Found on Google, the search builder, analytics and the themes, and what to do
  when matches are few.

## 1.2.0 (2026-12-16): Your resume

**Added**

- **Upload your resume** (Settings, Which jobs): Pathfinder saves it where fit scores, emails and tailored resumes look,
  and keeps the one it replaces.
- It reads your skills from the resume, on your computer and without AI. A posting has to mention at least two of them
  to be a match, and matches that mention more come first. Change the number, or set 0 to turn the filter off. Nothing
  changes until you upload a resume or add skills.
- Reading PDFs needs a new part, `pypdf`. Pathfinder's Update button installs it; from a terminal, run `pip install -e ".[app]"`.

**Changed**

- The match score shows out of 100 instead of as raw points: 75 and up is Strong, 60 Good and 40 Fair. The order of your
  matches and what counts as Strong or Good stay the same.

**Fixed**

- Google links Serper couldn't look up the first time are asked for once more.

## 1.1.0 (2026-12-16): Jobs found on Google, and a search builder

[Every line changed](https://github.com/PDixant/findJobApplications/compare/5b8ce64...d9750fe)

**Added**

- **Jobs, Found on Google**: every job from your latest web searches, and why each one is or isn't in your matches.
- **Search builder** (Settings, Finding companies): pick job boards, titles and places, and it writes searches that fit
  Google's 32-word limit and points out anything that would waste them. **Try in Google** opens one in your browser.
- A place starting with `=` has to be everything a job says about where it is: `=Remote` matches a job that only says Remote.

**Fixed**

- Web search was skipping most results. Since 30 October 2026 Google hides the address of results past the top three
  behind its own links, and Pathfinder didn't know them as job boards. It now asks Serper for the real address.
- The line under a tab stays in place when the counts load.

**Changed**

- Searches no longer leave out pages that mention India by default. That also hid jobs in places you want, at companies
  with an office in India. Jobs in India are still skipped by location. Settings you've already saved don't change: to
  match, clear **Leave out words** under Settings, Finding companies.
- Punctuation in a place doesn't matter: `Remote US` matches "Remote - US" and "Remote (US)".
- Your matches show newest first unless you pick **Best match**, which is remembered.

**What's sent where**

- With a Serper key, the hidden Google links from your searches are sent back to Serper to get the real addresses. They
  go to the service that returned them, with the same key, and nothing about you is added.

## 1.0.0 (2026-11-25)

First public release, 2026-11-25. Changes between it and 2026-12-16 are in the commit history.
