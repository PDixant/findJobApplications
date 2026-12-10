import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { api, send, type AiStatus, type Fit, type Job, type JobDetailsData, type JobEdit, type Meta, type PostingPage,
  type Tailored } from "../api";
import { Drawer, Empty, ErrorNote, External, Icon, PillSelect, SearchInput, Tabs, useDismiss, usePopSide } from "../components/bits";
import { useClaudeConsent } from "../components/ClaudeConsent";
import { FitBadge, Flags, MatchCell, MatchReasons, payRange, payText, payUnit, WORKPLACES } from "../components/Fit";
import { toast } from "../live";
import { Pager, Table, TableSkeleton, usePageSize } from "../components/Table";
import { ago, day, foundAt, fromRun, n, plural, when, withinDay } from "../format";
import { loadPrefs, savePrefs, useEditJob, useJobs, useMeta, useSummary } from "../queries";
import { go, useRoute } from "../router";
import { Nominations, useNominations } from "./Nominations";
import { useRunActions } from "../components/RunControls";

/** Jobs: your matches, or every saved posting. The tabs share one header so the line can slide. */
export function JobsScreen({ view }: { view: "jobs" | "postings" | "nominations" }) {
  const jobs = useJobs();
  const summary = useSummary();
  const nominations = useNominations();
  return (
    <>
      <header className="page-head with-tabs">
        <h1>Jobs</h1>
        <Tabs label="Jobs views" active={view} onPick={(v) => go(v)} items={[
          { id: "jobs", label: "Your matches", count: jobs.data ? n(jobs.data.filter((j) => j.open).length) : "" },
          { id: "nominations", label: "Nominations", count: nominations.data ? n(nominations.data.length) : "" },
          { id: "postings", label: "All saved postings", count: summary.data ? n(summary.data.postings.open) : "" },
        ]} />
      </header>
      <hr className="character" style={{ marginBottom: 32 }} />
      {view === "jobs" ? <Matches /> : view === "nominations" ? <Nominations /> : <Postings />}
    </>
  );
}

// ------------------------------------------------------------------ your matches

type Filters = {
  text: string; regions: string[]; level: string; status: string; outreach: string; fit: string; workplace: string;
  only: string; closed: boolean; found: string; repeats: boolean;
};
const NO_FILTERS: Filters = {
  text: "", regions: [], level: "", status: "", outreach: "", fit: "", workplace: "", only: "", closed: false, found: "",
  repeats: false,
};
const FOUND_CHOICES: Record<string, string> = { run: "Your last run", day: "Last 24 hours" };
const FIT_CHOICES: Record<string, string> = { APPLY: "Apply", STRETCH: "Stretch", SKIP: "Skip", none: "Not scored" };
const ONLY: Record<string, (j: Job) => boolean> = {
  "With a pay range": (j) => Boolean(j.pay),
  "Where you know someone": (j) => j.connections > 0,
  "No work permit limits": (j) => !(j.work_auth ?? []).length,
  "Within your years": (j) => !j.years_over,
  "Relocation help": (j) => j.relocation === true,
  "Fresh (not reposted)": (j) => !j.reposted && !j.long_open,
  "Opened, still marked New": (j) => Boolean(j.opened) && j.status === "New",
};

function Matches() {
  const jobs = useJobs();
  const meta = useMeta();
  const route = useRoute();
  const picked = route.params.get("job");
  const foundParam = route.params.get("found");
  const summary = useSummary();
  const lastRun = summary.data?.last_run ?? null;
  const [filters, setFilters] = useState<Filters>(() => {
    const saved = loadPrefs("jobFilters", NO_FILTERS);
    return foundParam && foundParam in FOUND_CHOICES ? { ...NO_FILTERS, found: foundParam } : saved;
  });
  const [selected, setSelected] = useState<string | null>(picked);
  useEffect(() => { if (picked) setSelected(picked); }, [picked]);
  useEffect(() => savePrefs("jobFilters", filters), [filters]);
  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const [order, setOrder] = useState<"match" | "found">(() => (loadPrefs("jobOrder", { by: "match" }).by === "found" ? "found" : "match"));
  const orderBy = (by: "match" | "found") => { setOrder(by); savePrefs("jobOrder", { by }); };
  const { start, busy } = useRunActions();

  const shown = useMemo(() => {
    const words = filters.text.toLowerCase().split(/\s+/).filter(Boolean);
    return (jobs.data ?? []).filter((j) => {
      if (!filters.closed && !j.open && j.key !== picked) return false;
      if (!filters.repeats && j.same_as && j.key !== picked) return false;
      if (filters.regions.length && !filters.regions.includes(j.region)) return false;
      if (filters.level && j.level !== filters.level) return false;
      if (filters.status && j.status !== filters.status) return false;
      if (filters.outreach && (j.outreach || "None") !== filters.outreach) return false;
      if (filters.fit && (j.fit?.verdict ?? "none") !== filters.fit) return false;
      if (filters.workplace && j.workplace !== filters.workplace) return false;
      if (filters.only && ONLY[filters.only] && !ONLY[filters.only](j)) return false;
      if (filters.found === "run" && !fromRun(j.found, lastRun)) return false;
      if (filters.found === "day" && !withinDay(j.found)) return false;
      const hay = `${j.title} ${j.company} ${j.locations.join(" ")} ${j.stack.join(" ")}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [jobs.data, filters, picked, lastRun]);

  // A posting you just opened shows as opened without waiting for the next refresh.
  const client = useQueryClient();
  useEffect(() => {
    const refresh = () => client.invalidateQueries({ queryKey: ["jobs"] });
    window.addEventListener("pf:opened", refresh);
    return () => window.removeEventListener("pf:opened", refresh);
  }, [client]);
  // Opened but never marked: a nudge to mark the ones you applied to, which also teaches the ranking.
  const unmarked = useMemo(() => (jobs.data ?? []).filter((j) => j.open && j.opened && j.status === "New").length, [jobs.data]);

  const editJob = useEditJob();
  const onEdit = editJob.mutate;
  // The Fit column is for Claude's fit check; it shows only once some job has one.
  const withFit = Boolean(jobs.data?.some((j) => j.fit));
  const columns = useMemo(() => jobColumns(meta.data, lastRun, (key, changes) => onEdit({ key, changes }), withFit),
    [meta.data, lastRun, onEdit, withFit]);
  const job = jobs.data?.find((j) => j.key === selected) ?? null;
  const filtered = JSON.stringify({ ...filters, closed: false, repeats: false }) !== JSON.stringify(NO_FILTERS);
  const close = () => {
    setSelected(null);
    if (picked) history.replaceState(null, "", "#/jobs");
  };

  return (
    <>
      <ScoreUnscored />
      {unmarked >= 3 && filters.only !== "Opened, still marked New" && (
        <div className="notice info" role="status">
          <Icon name="info" />
          <span>You opened {plural(unmarked, "job")} that {unmarked === 1 ? "is" : "are"} still marked New. Marking the ones you
            applied to or passed on keeps your Pipeline right and moves similar jobs up or down.{" "}
            <button className="text-button" onClick={() => set({ only: "Opened, still marked New" })}>Show them</button></span>
        </div>
      )}
      <div className="toolbar" role="search">
        <SearchInput value={filters.text} onChange={(text) => set({ text })} label="Search your matches"
          placeholder="Title, company, place or stack" />
        <PillSelect label="Found" value={filters.found} onChange={(found) => set({ found })} options={Object.keys(FOUND_CHOICES)}
          labels={FOUND_CHOICES} any="Any time" />
        <RegionFilter regions={meta.data?.regions.map((r) => r.name) ?? []} value={filters.regions} onChange={(regions) => set({ regions })} />
        <PillSelect label="Fit" value={filters.fit} onChange={(fit) => set({ fit })} options={Object.keys(FIT_CHOICES)} labels={FIT_CHOICES} />
        <PillSelect label="Status" value={filters.status} onChange={(status) => set({ status })} options={meta.data?.statuses ?? []} />
        <PillSelect label="Outreach" value={filters.outreach} onChange={(outreach) => set({ outreach })}
          options={["None", ...(meta.data?.outreach ?? [])]} />
        <MoreFilters filters={filters} set={set} />
        <span className="toolbar-end">
          <span className="segmented" role="group" aria-label="Order">
            <button aria-pressed={order === "match"} onClick={() => orderBy("match")}>Best match</button>
            <button aria-pressed={order === "found"} onClick={() => orderBy("found")}>Newest</button>
          </span>
          {jobs.data && <span className="num">{n(shown.length)} of {n(filters.closed ? jobs.data.length : jobs.data.filter((j) => j.open).length)}</span>}
          {filtered && <button className="text-button" onClick={() => setFilters({ ...NO_FILTERS, closed: filters.closed })}>Clear filters</button>}
        </span>
      </div>
      <ErrorNote error={jobs.error} />
      {!jobs.data ? <TableSkeleton /> : shown.length === 0 ? (
        jobs.data.length ? (
          <Empty title="Nothing fits these filters"
            action={<button className="button" onClick={() => setFilters({ ...NO_FILTERS, closed: filters.closed })}>Clear filters</button>}>
            Clear a filter, or turn on Show closed under More.
          </Empty>
        ) : (
          <Empty title="No matches yet"
            action={<button className="button primary" onClick={() => start("full")} disabled={busy}>Run now</button>}>
            Matches appear here after a run finds postings that fit your settings.
          </Empty>
        )
      ) : (
        <Table key={order} label="Your matches" data={shown} columns={columns} rowKey={(j) => j.key} selected={selected}
          onOpen={(j) => setSelected(j.key)} initialSort={[{ id: order, desc: true }]} paged
          rowClass={(j) => (j.open ? "" : "is-closed")} />
      )}
      <Drawer open={Boolean(job)} onClose={close} title={job?.title ?? ""}
        sub={job ? [job.company, job.region, job.posted ? `posted ${ago(job.posted)}` : `found ${ago(job.found)}`].join(" · ") : null}
        foot={job && <JobFoot job={job} meta={meta.data} onEdit={(changes) => onEdit({ key: job.key, changes })} />}>
        {job && <JobDetails job={job} onEdit={(changes) => onEdit({ key: job.key, changes })} />}
      </Drawer>
    </>
  );
}

/** Regions are several at once, so they get their own small menu of checkboxes. */
function RegionFilter({ regions, value, onChange }: { regions: string[]; value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, () => setOpen(false));
  const side = usePopSide(box, open);
  return (
    <div className={`filter-pop ${side}`} ref={box}>
      <span className={`pill-select ${value.length ? "is-set" : ""}`}>
        Region: <b>{value.length === 0 ? "Any" : value.length === 1 ? value[0] : `${value.length} regions`}</b>
        <button className="pill-hit" aria-expanded={open} aria-label="Region" onClick={() => setOpen((o) => !o)} />
      </span>
      {open && (
        <div className="popover" role="group" aria-label="Regions">
          <div className="checks">
            {regions.map((r) => (
              <label key={r} className="check">
                <input type="checkbox" checked={value.includes(r)}
                  onChange={(e) => onChange(e.target.checked ? [...value, r] : value.filter((x) => x !== r))} />
                {r}
              </label>
            ))}
          </div>
          {value.length > 0 && <button className="text-button" style={{ alignSelf: "flex-start" }} onClick={() => onChange([])}>Any region</button>}
        </div>
      )}
    </div>
  );
}

function MoreFilters({ filters, set }: { filters: Filters; set: (p: Partial<Filters>) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, () => setOpen(false));
  const count = [filters.level, filters.workplace, filters.only].filter(Boolean).length + (filters.closed ? 1 : 0)
    + (filters.repeats ? 1 : 0);
  const side = usePopSide(box, open);
  return (
    <div className={`filter-pop ${side}`} ref={box}>
      <span className={`pill-select ${count ? "is-set" : ""}`}>
        More{count ? <b>: {count}</b> : null}
        <button className="pill-hit" aria-expanded={open} aria-label="More filters" onClick={() => setOpen((o) => !o)} />
      </span>
      {open && (
        <div className="popover" role="group" aria-label="More filters">
          <label className="field-stack">Level
            <select value={filters.level} onChange={(e) => set({ level: e.target.value })}>
              <option value="">Any</option>
              {["Senior/Lead", "Mid", "Unlabelled"].map((o) => <option key={o}>{o}</option>)}
            </select>
          </label>
          <label className="field-stack">Where you work
            <select value={filters.workplace} onChange={(e) => set({ workplace: e.target.value })}>
              <option value="">Any</option>
              {Object.entries(WORKPLACES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="field-stack">Only
            <select value={filters.only} onChange={(e) => set({ only: e.target.value })}>
              <option value="">Any</option>
              {Object.keys(ONLY).map((o) => <option key={o}>{o}</option>)}
            </select>
          </label>
          <label className="switch">
            <input type="checkbox" checked={filters.closed} onChange={(e) => set({ closed: e.target.checked })} />
            Show closed postings
          </label>
          <label className="switch">
            <input type="checkbox" checked={filters.repeats} onChange={(e) => set({ repeats: e.target.checked })} />
            Show every posting of the same job
          </label>
        </div>
      )}
    </div>
  );
}

function StatusSelect({ job, meta, onEdit, quiet }: { job: Job; meta?: Meta; onEdit: (c: JobEdit) => void; quiet?: boolean }) {
  return (
    <select className={quiet ? "inline-select" : undefined} value={job.status} aria-label={`Status for ${job.title}`}
      onChange={(e) => onEdit({ status: e.target.value })}>
      {(meta?.statuses ?? [job.status]).map((s) => <option key={s} value={s}>{s}</option>)}
    </select>
  );
}

function OutreachSelect({ job, meta, onEdit, quiet }: { job: Job; meta?: Meta; onEdit: (c: JobEdit) => void; quiet?: boolean }) {
  return (
    <select className={quiet ? `inline-select ${job.outreach ? "" : "is-empty"}` : undefined} value={job.outreach}
      aria-label={`Outreach for ${job.title}`} onChange={(e) => onEdit({ outreach: e.target.value })}>
      <option value="">{quiet ? "None" : "No outreach"}</option>
      {(meta?.outreach ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
    </select>
  );
}

function jobColumns(meta: Meta | undefined, lastRun: string | null, onEdit: (key: string, c: JobEdit) => void, withFit: boolean): ColumnDef<Job, any>[] { // eslint-disable-line @typescript-eslint/no-explicit-any
  return [
    {
      id: "found", header: "Found", accessorFn: (j) => j.found ?? "", size: 104,
      cell: (c) => {
        const latest = fromRun(c.row.original.found, lastRun);
        return (
          <span className={`found-cell num ${latest ? "is-latest" : ""}`} title={`${latest ? "From your last run. " : ""}Found ${when(c.row.original.found)}`}>
            {latest && <span className="jewel" aria-label="From your last run" />}
            {foundAt(c.row.original.found)}
          </span>
        );
      },
    },
    {
      id: "title", header: "Title", accessorFn: (j) => j.title.toLowerCase(),
      cell: (c) => (
        <span className="cell-stack">
          <span className="cell-main wraps"><External href={c.row.original.url} log={{ key: c.row.original.key, place: "matches" }}>{c.row.original.title}</External></span>
          <Flags job={c.row.original} />
        </span>
      ),
    },
    {
      id: "company", header: "Company", accessorFn: (j) => j.company.toLowerCase(), size: 180,
      cell: (c) => (
        <span className="cell-stack" title={c.row.original.score ? `Company signal ${c.row.original.score}, a rough read of its public facts` : undefined}>
          <span className="cell-main">{c.row.original.company}</span>
          <span className="cell-sub">{c.row.original.region}</span>
        </span>
      ),
    },
    {
      id: "match", header: "Match", accessorFn: (j) => j.rank?.score ?? -99, size: 168, sortDescFirst: true,
      cell: (c) => <MatchCell job={c.row.original} />,
    },
    ...(withFit ? [{
      id: "fit", header: "Fit", accessorFn: (j: Job) => j.fit?.score ?? -1, size: 124, sortDescFirst: true,
      cell: (c: { row: { original: Job } }) => <FitBadge fit={c.row.original.fit} />,
    }] : []),
    {
      id: "pay", header: "Pay", accessorFn: (j) => j.pay?.max ?? -1, size: 120, sortDescFirst: true, meta: { num: true },
      cell: (c) => {
        const pay = c.row.original.pay;
        return pay ? (
          <span className="cell-stack" title={pay.text}>
            <span className="cell-main num">{payRange(pay)}</span>
            <span className="cell-sub">{payUnit(pay)}</span>
          </span>
        ) : null;
      },
    },
    {
      id: "status", header: "Status", accessorKey: "status", size: 128,
      cell: (c) => <StatusSelect quiet job={c.row.original} meta={meta} onEdit={(ch) => onEdit(c.row.original.key, ch)} />,
    },
    {
      id: "outreach", header: "Outreach", accessorKey: "outreach", size: 120,
      cell: (c) => <OutreachSelect quiet job={c.row.original} meta={meta} onEdit={(ch) => onEdit(c.row.original.key, ch)} />,
    },
  ];
}

/** The sheet's foot: the one thing to do next, anchored low, and where the application stands. */
function JobFoot({ job, meta, onEdit }: { job: Job; meta?: Meta; onEdit: (c: JobEdit) => void }) {
  return (
    <>
      <External href={job.url} className="button primary" log={{ key: job.key, place: "job details" }}>Open the posting <Icon name="external" /></External>
      <StatusSelect job={job} meta={meta} onEdit={onEdit} />
      <OutreachSelect job={job} meta={meta} onEdit={onEdit} />
    </>
  );
}

/** Why this job is in your matches, in your own filter's words, so you can tune them. */
function WhyMatched({ job }: { job: Job }) {
  const parts = [
    job.title_word && <>the title has <strong>{job.title_word}</strong></>,
    job.region && <>it's in <strong>{job.region}</strong></>,
    job.stack.length > 0 && <>it mentions <strong>{job.stack.slice(0, 4).join(", ")}</strong>{job.stack.length > 4 ? ` and ${job.stack.length - 4} more` : ""}</>,
  ].filter(Boolean);
  if (job.nominated) {
    return (
      <p className="why-matched">
        <span className="eyebrow">Why it's here</span>
        <span>You added it from Nominations. It was held back because: {job.nominated}.</span>
      </p>
    );
  }
  if (!parts.length) return null;
  return (
    <p className="why-matched">
      <span className="eyebrow">Why it's here</span>
      <span>{parts.map((p, i) => <Fragment key={i}>{i ? (i === parts.length - 1 ? " and " : ", ") : ""}{p}</Fragment>)}.{" "}
        <button className="text-button" onClick={() => go("settings", { tab: "jobs" })}>Change what matches</button></span>
    </p>
  );
}

function JobDetails({ job, onEdit }: { job: Job; onEdit: (c: JobEdit) => void }) {
  const [notes, setNotes] = useState(job.notes);
  useEffect(() => setNotes(job.notes), [job.key, job.notes]);
  const notesChanged = notes !== job.notes;
  const description = useQuery({
    queryKey: ["description", job.key],
    queryFn: () => api<{ text: string | null }>(`description?key=${encodeURIComponent(job.key)}`),
    staleTime: Infinity,
  });
  return (
    <div className="details">
      <FitPanel job={job} />
      <WhyMatched job={job} />
      <MatchReasons job={job} />
      <section className="sheet-section" aria-label="About the job">
        <dl className="facts">
          {job.pay && <div><dt>Pay</dt><dd>{payText(job.pay)} <span className="quiet">({job.pay.text})</span></dd></div>}
          {job.workplace && <div><dt>Where you work</dt><dd>{WORKPLACES[job.workplace]}</dd></div>}
          {job.years != null && (
            <div><dt>Experience</dt><dd>Asks for {job.years}+ years{job.years_over ? ", more than you set in Settings" : ""}</dd></div>
          )}
          {job.relocation != null && <div><dt>Relocation</dt><dd>{job.relocation ? "Help offered" : "Not offered"}</dd></div>}
          {(job.work_auth ?? []).length > 0 && <div><dt>Work permit</dt><dd>{job.work_auth!.map((a) => a.label).join(", ")}</dd></div>}
          {(job.reposted || job.long_open) && (
            <div><dt>History</dt><dd>{[job.reposted && "Posted here before under the same title",
              job.long_open && `Open for ${job.open_days} days`].filter(Boolean).join(". ")}</dd></div>
          )}
          <div><dt>Location</dt><dd>{job.locations.join("; ") || "Not listed"}</dd></div>
          <div><dt>Level</dt><dd>{job.level}</dd></div>
          <div><dt>Posted</dt><dd>{job.posted ? `${when(job.posted)} (${ago(job.posted)})` : "No date on the posting"}</dd></div>
          <div><dt>Found</dt><dd>{when(job.found)}</dd></div>
          <div><dt>Stack match</dt><dd>{job.stack.join(", ") || "None"}</dd></div>
          {job.score && <div><dt>Company signal</dt><dd>{job.score}, a rough read of its public facts (see Companies)</dd></div>}
          <div><dt>Board</dt><dd>{job.provider}</dd></div>
          {!job.open && <div><dt>Closed</dt><dd>{day(job.closed)}</dd></div>}
        </dl>
      </section>
      <section className="sheet-section" aria-labelledby="notes-title">
        <h3 id="notes-title">Your notes</h3>
        <textarea value={notes} rows={3} aria-labelledby="notes-title" placeholder="Who referred you, the salary they mentioned, the next step"
          onChange={(e) => setNotes(e.target.value)} onBlur={() => notesChanged && onEdit({ notes })} />
        {notesChanged && <p className="hint" style={{ marginTop: 8 }}>Saved when you click outside the box.</p>}
      </section>
      <ResumePanel job={job} />
      <PeoplePanel job={job} />
      <section className="sheet-section" aria-labelledby="desc-title">
        <h3 id="desc-title">Description</h3>
        {description.isLoading && <p className="hint">Loading the description</p>}
        <ErrorNote error={description.error} />
        {description.data && (description.data.text
          ? <div className="reading">{tidy(description.data.text)}</div>
          : <p className="hint">The description wasn't downloaded. Open the posting to read it.</p>)}
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ Claude and people you know

const REQ: Record<string, { icon: string; word: string }> = {
  MET: { icon: "check", word: "Have it" }, PARTIAL: { icon: "dash", word: "Partly" }, MISSING: { icon: "close", word: "Missing" },
};

function useDetails(job: Job) {
  return useQuery({
    queryKey: ["job-details", job.key, job.fit?.score, job.tailored, job.connections],
    queryFn: () => api<JobDetailsData>(`jobs/details?key=${encodeURIComponent(job.key)}`),
  });
}

const SCORE_AT_ONCE = 20;

/** Matches with no fit score: one button to score the newest ones, with what it costs shown. */
function ScoreUnscored() {
  const ai = useAi();
  const client = useQueryClient();
  const consent = useClaudeConsent();
  const [busy, setBusy] = useState(false);
  const a = ai.data;
  if (!a || !a.key_set || !a.unscored || a.scoring) {
    return a?.scoring ? <p className="notice info score-unscored"><Icon name="info" size={20} /><span>Scoring your matches. Fit scores appear as each one finishes.</span></p> : null;
  }
  const left = a.limit ? Math.max(0, a.limit - a.used) : Infinity;
  const count = Math.min(SCORE_AT_ONCE, a.unscored, left);
  async function score() {
    if (!(await consent.ensure())) return;
    setBusy(true);
    try {
      const r = await send<{ queued: number }>(`jobs/fit/unscored?limit=${count}`, "POST");
      toast(`Scoring ${plural(r.queued, "match", "matches")}. Scores appear as each one finishes.`, "good");
      client.invalidateQueries({ queryKey: ["ai"] });
    } catch (e) {
      toast(e instanceof Error ? e.message : "Claude couldn't start. Try again in a minute.", "bad");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="notice info score-unscored">
      <Icon name="info" size={20} />
      <div>
        <span>{plural(a.unscored, "match has", "matches have")} no fit score yet.{" "}
          {count > 0 ? `Scoring the newest ${n(count)} uses ${n(count)} of your ${a.limit ? n(left) : "unlimited"} Claude requests left this month.`
            : "This month's Claude limit is used up; raise it in Settings, Claude and email."}</span>
        {count > 0 && <button className="text-button" onClick={score} disabled={busy}>{busy ? "Starting" : `Score ${n(count)}`}</button>}
      </div>
    </div>
  );
}

function useAi() {
  return useQuery({ queryKey: ["ai"], queryFn: () => api<AiStatus>("ai"), staleTime: 30_000 });
}

function useClaude(job: Job, what: "fit" | "tailor") {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const consent = useClaudeConsent();
  async function run() {
    if (!(await consent.ensure())) return;
    setBusy(true);
    try {
      await send<Fit | Tailored>(`jobs/${what}?key=${encodeURIComponent(job.key)}`, "POST");
      await client.invalidateQueries({ queryKey: ["jobs"] });
      client.invalidateQueries({ queryKey: ["ai"] });
      client.invalidateQueries({ queryKey: ["job-details", job.key] });
      toast(what === "fit" ? `Fit scored for ${job.title}.` : `Tailored resume saved for ${job.company}.`, "good");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Claude couldn't do that. Try again in a minute.", "bad");
    } finally {
      setBusy(false);
    }
  }
  return { busy, run, dialog: consent.dialog };
}

function FitPanel({ job }: { job: Job }) {
  const details = useDetails(job);
  const ai = useAi();
  const { busy, run, dialog } = useClaude(job, "fit");
  const fit = details.data?.fit;
  return (
    <section className="sheet-section" aria-labelledby="fit-title">
      {dialog}
      <div className="fit-head">
        <div>
          <p className="eyebrow" id="fit-title">Fit for you</p>
          {job.fit ? (
            <p className="fit-score"><span className="t-display-m">{job.fit.score}</span><FitBadge fit={job.fit} score={false} /></p>
          ) : <p className="t-title-s" style={{ marginTop: 8 }}>Not scored yet</p>}
        </div>
        <button className="button small" onClick={run} disabled={busy || (ai.data ? !ai.data.key_set : false)}>
          {busy ? "Reading the posting" : fit ? "Score again" : "Score my fit"}
        </button>
      </div>
      {fit ? (
        <>
          <p className="t-body-s secondary">{fit.summary}</p>
          {fit.requirements.length > 0 && (
            <ul className="reqs">
              {fit.requirements.map((r) => (
                <li key={r.text} className={`req req-${r.status.toLowerCase()}`}>
                  <Icon name={REQ[r.status].icon} />
                  <span>{r.text}</span>
                  <span className="req-word">{REQ[r.status].word}</span>
                </li>
              ))}
            </ul>
          )}
          {fit.gaps.length > 0 && <p className="hint" style={{ marginTop: 16 }}>Gaps: {fit.gaps.join("; ")}</p>}
        </>
      ) : (
        <p className="hint">
          {ai.data && !ai.data.key_set
            ? "Add your Anthropic key in Settings, under Keys, and Claude scores how well each match fits your resume."
            : "Claude reads the posting and your resume and says Apply, Stretch or Skip, with what you have and what's missing."}
        </p>
      )}
    </section>
  );
}

function ResumePanel({ job }: { job: Job }) {
  const details = useDetails(job);
  const ai = useAi();
  const { busy, run, dialog } = useClaude(job, "tailor");
  const t = details.data?.tailored;
  const open = (path: string, folder = false) =>
    send("files/open", "POST", { path, folder }).catch((e) => toast(e instanceof Error ? e.message : "That file didn't open.", "bad"));
  const ready = ai.data?.key_set && ai.data.resume_tex_found;
  return (
    <section className="sheet-section" aria-labelledby="resume-title">
      {dialog}
      <h3 id="resume-title">Tailored resume</h3>
      {t ? (
        <>
          <p className="t-body-s secondary">Made {new Date(t.at).toLocaleDateString()}. {t.notes}</p>
          <div className="file-actions">
            {t.pdf && <button className="button small" onClick={() => open(t.pdf!)}>Open the PDF</button>}
            <button className="button small" onClick={() => open(t.tex)}>Open the .tex</button>
            <button className="text-button" onClick={() => open(t.tex, true)}>Show in folder</button>
          </div>
          {t.problem && <p className="hint" style={{ marginTop: 16 }}>{t.problem}</p>}
          {t.numbers_to_find.length > 0 && (
            <div className="numbers" style={{ marginTop: 16 }}>
              <p className="hint">Numbers that would make it stronger, if you have them:</p>
              <ul>{t.numbers_to_find.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          )}
          {t.pdf && <p className="hint" style={{ marginTop: 16 }}>Outreach attaches this PDF for {job.company}.</p>}
        </>
      ) : (
        <p className="hint">
          {ai.data && !ai.data.resume_tex_found
            ? `Put your base LaTeX resume in the Pathfinder folder as ${ai.data.resume_tex} and Claude rewrites it for this posting.`
            : "Claude rewrites your base LaTeX resume for this posting, using only facts already in it, and saves a .tex (and a PDF when LaTeX is installed)."}
        </p>
      )}
      <div className="file-actions">
        <button className="button small" onClick={run} disabled={busy || !ready}>
          {busy ? "Writing your resume, about a minute" : t ? "Tailor again" : "Tailor my resume"}
        </button>
      </div>
    </section>
  );
}

function PeoplePanel({ job }: { job: Job }) {
  const details = useDetails(job);
  const people = details.data?.people ?? [];
  if (!job.connections || !people.length) return null;
  return (
    <section className="sheet-section" aria-labelledby="people-title">
      <h3 id="people-title">People you know at {job.company}</h3>
      <ul className="people-list">
        {people.map((p) => (
          <li key={p.url || p.first + p.last}>
            {p.url ? <External href={p.url}>{p.first} {p.last}</External> : `${p.first} ${p.last}`}
            <span className="quiet"> {p.position}</span>
          </li>
        ))}
      </ul>
      <p className="hint" style={{ marginTop: 16 }}>A referral from someone you know beats a cold application. Ask before the recruiter email.</p>
    </section>
  );
}

const tidy = (text: string) => text.replace(/[ \t ]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();

// ------------------------------------------------------------------ all postings

function Postings() {
  const [q, setQ] = useState("");
  const [where, setWhere] = useState("");
  const [status, setStatus] = useState("open");
  const [span, setSpan] = useState<"week" | "all">("week");
  const [page, setPage] = useState(1);
  const [debounced, setDebounced] = useState({ q: "", where: "" });
  useEffect(() => {
    const t = window.setTimeout(() => { setDebounced({ q, where }); setPage(1); }, 250);
    return () => window.clearTimeout(t);
  }, [q, where]);
  const [size, setSize] = usePageSize();
  const postings = useQuery({
    queryKey: ["postings", debounced, status, page, size, span],
    queryFn: () => api<PostingPage>(`postings?${new URLSearchParams({
      q: debounced.q, where: debounced.where, status, page: String(page), size: String(size), days: span === "week" ? "7" : "0",
    })}`),
    placeholderData: keepPreviousData,
  });
  const data = postings.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / size)) : 1;

  const columns = useMemo<ColumnDef<PostingPage["rows"][number], any>[]>(() => [ // eslint-disable-line @typescript-eslint/no-explicit-any
    { id: "seen", header: "First seen", size: 104,
      cell: (c) => <span className="quiet num" title={when(c.row.original.first_seen)}>{day(c.row.original.first_seen)}</span> },
    { id: "posted", header: "Posted", size: 96, cell: (c) => <span className="quiet num">{day(c.row.original.posted)}</span> },
    { id: "company", header: "Company", size: 180, cell: (c) => <span className="cell-main">{c.row.original.company}</span> },
    { id: "title", header: "Title",
      cell: (c) => <span className="cell-main"><External href={c.row.original.url} log={{ key: c.row.original.key, place: "all postings" }}>{c.row.original.title}</External></span> },
    { id: "where", header: "Location", size: 240, cell: (c) => <span className="quiet">{c.row.original.locations.join("; ")}</span> },
    { id: "tracked", header: "Tracker", size: 104, cell: (c) => (c.row.original.tracked ? <span className="badge">Tracked</span> : null) },
  ], []);

  return (
    <>
      <div className="toolbar" role="search">
        <SearchInput value={q} onChange={setQ} label="Search all saved postings" placeholder="Title or company" />
        <SearchInput value={where} onChange={setWhere} label="Location" placeholder="Location, such as Vancouver" />
        <div className="segmented" role="group" aria-label="Which postings">
          {[["open", "Open"], ["closed", "Closed"], ["all", "All"]].map(([v, label]) => (
            <button key={v} aria-pressed={status === v} onClick={() => { setStatus(v); setPage(1); }}>{label}</button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label="First seen">
          {([["week", "Past week"], ["all", "Any time"]] as const).map(([v, label]) => (
            <button key={v} aria-pressed={span === v} onClick={() => { setSpan(v); setPage(1); }}>{label}</button>
          ))}
        </div>
        <span className="toolbar-end">{data && <span className="num">{plural(data.total, "posting")}, newest first</span>}</span>
      </div>
      <p className="hint" style={{ marginBottom: 16 }}>Every posting from every board, matched or not. Details are kept for a
        week: after that, postings taken down are deleted and older ones keep only their title and link, so the file stays small.</p>
      <ErrorNote error={postings.error} />
      {!data ? <TableSkeleton /> : data.rows.length ? (
        <Table label="All saved postings" data={data.rows} columns={columns} rowKey={(p) => p.key} sortable={false} />
      ) : (
        <Empty small title="No saved postings fit this search">Try fewer words, or a nearby place.</Empty>
      )}
      {data && (
        <Pager page={page} pages={pages} total={data.total} size={size} onPage={setPage}
          onSize={(s) => { setSize(s); setPage(1); }} />
      )}
    </>
  );
}
