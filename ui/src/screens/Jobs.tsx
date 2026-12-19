import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, logOpen, send, type AiStatus, type Fit, type Job, type JobDetailsData, type JobEdit, type Meta, type PostingPage,
  type Tailored } from "../api";
import { ActiveFilterStrip, type FilterChip } from "../components/ActiveFilterStrip";
import { Empty, ErrorNote, External, Icon, LineProgress, PillSelect, QuickView, SearchInput, Tabs, useDismiss, usePopSide } from "../components/bits";
import { useClaudeConsent } from "../components/ClaudeConsent";
import { LookingUp, MessageDialog, PickBar, RecruiterCell, RecruiterPanel } from "../components/Recruiter";
import { FitBadge, Flags, GapList, MatchCell, MatchReasons, payText, WORKPLACES, type GapBrief } from "../components/Fit";
import { toast, useLatestRun } from "../live";
import { convertMany, convertOne, convertProgressLabel, useConvert } from "../convert";
import { AppColumnDef, Pager, Table, TableSkeleton, usePageSize } from "../components/Table";
import { ago, day, formatCompactPay, foundAt, fromRun, n, plural, when, withinDay } from "../format";
import { loadPrefs, savePrefs, useEditJob, useJobs, useMeta, useSummary } from "../queries";
import { go, useRoute } from "../router";
import { useRunActions } from "../components/RunControls";
import { FoundOnGoogle } from "./FoundOnGoogle";
import { APPLICATION_STATUSES, ApplicationStatus, isApplication } from "../components/ApplicationStatus";

/** Jobs: your matches, or every saved posting. The tabs share one header so the line can slide. */
export function JobsScreen({ view }: { view: "jobs" | "applied" | "postings" | "google" }) {
  const summary = useSummary();
  return (
    <>
      <header className="page-head with-tabs">
        <h1>Jobs</h1>
        <Tabs label="Jobs views" active={view} onPick={(v) => go(v)} items={[
          { id: "jobs", label: "Your matches", count: summary.data ? n(summary.data.jobs.matches ?? summary.data.jobs.open) : "" },
          { id: "applied", label: "Applied", count: summary.data?.jobs.applications != null ? n(summary.data.jobs.applications) : "" },
          { id: "postings", label: "All saved postings", count: summary.data ? n(summary.data.postings.open) : "" },
          { id: "google", label: "Found on Google", count: "" },
        ]} />
      </header>
      <hr className="character" style={{ marginBottom: 32 }} />
      {view === "jobs" || view === "applied" ? <Matches key={view} applied={view === "applied"} />
        : view === "google" ? <FoundOnGoogle /> : <Postings />}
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
const FOUND_CHOICES: Record<string, string> = { recent: "Last 5 days", run: "Latest run", day: "Last 24 hours" };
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

const typingTarget = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
};

/** J/K move the row cursor without a prior click. A/S/O and / no-op while an input is focused. */
function useJobsKeyboard({ label, jobs, selected, onPeek, onEdit, search }: {
  label: string; jobs: Job[]; selected: string | null; onPeek: (key: string) => void;
  onEdit: (key: string, changes: JobEdit) => void; search: { current: HTMLInputElement | null };
}) {
  const latest = useRef({ label, jobs, selected, onPeek, onEdit });
  latest.current = { label, jobs, selected, onPeek, onEdit };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      if (typingTarget(e.target)) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest(".popover, .application-status-popover, [role='dialog']")) return;
      const now = latest.current;
      const table = document.querySelector(`table[aria-label="${CSS.escape(now.label)}"]`);
      const rows = table ? [...table.querySelectorAll<HTMLElement>("tbody tr[tabindex]")] : [];
      const active = target?.closest<HTMLElement>("tr[tabindex]") ?? null;
      const activeIndex = active ? rows.indexOf(active) : -1;
      if (e.key === "/") {
        e.preventDefault();
        search.current?.focus();
        return;
      }
      if (e.key === "j" || e.key === "J" || e.key === "k" || e.key === "K") {
        if (!rows.length) return;
        e.preventDefault();
        const down = e.key === "j" || e.key === "J";
        const from = activeIndex >= 0 ? activeIndex : rows.findIndex((row) => row.getAttribute("data-key") === now.selected);
        const next = from < 0 ? (down ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, from + (down ? 1 : -1)));
        rows[next]?.focus();
        return;
      }
      const currentKey = active?.getAttribute("data-key") || now.selected;
      const job = now.jobs.find((item) => item.key === currentKey);
      if (!job) return;
      if (e.key === "Enter" || e.key === " ") {
        if (!active || (target !== active && target?.closest("a, button, input, select, textarea, label"))) return;
        e.preventDefault();
        now.onPeek(job.key);
        return;
      }
      if (e.key === "a" || e.key === "A") {
        if (job.status !== "New" && job.status !== "Old" && job.status !== "Applied" && job.status !== "Skipped") return;
        e.preventDefault();
        now.onEdit(job.key, { status: job.status === "Applied" ? "New" : "Applied" });
        return;
      }
      if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        now.onEdit(job.key, { status: job.status === "Skipped" ? "New" : "Skipped" });
        return;
      }
      if (e.key === "o" || e.key === "O") {
        e.preventDefault();
        logOpen(job.key, "keyboard");
        window.open(job.url, "_blank", "noopener,noreferrer");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [search]);
}

function filterChips(filters: Filters, defaults: Filters, set: (patch: Partial<Filters>) => void): FilterChip[] {
  const chips: FilterChip[] = [];
  const add = (id: string, label: string, patch: Partial<Filters>) => chips.push({ id, label, onRemove: () => set(patch) });
  if (filters.text && filters.text !== defaults.text) add("text", `Search: ${filters.text}`, { text: defaults.text });
  if (filters.found !== defaults.found) {
    add("found", `Found: ${filters.found ? (FOUND_CHOICES[filters.found] ?? filters.found) : "Any time"}`, { found: defaults.found });
  }
  for (const region of filters.regions) {
    if (!defaults.regions.includes(region)) {
      add(`region-${region}`, `Region: ${region}`, { regions: filters.regions.filter((item) => item !== region) });
    }
  }
  if (filters.fit !== defaults.fit) add("fit", `Fit: ${FIT_CHOICES[filters.fit] ?? filters.fit}`, { fit: defaults.fit });
  if (filters.status !== defaults.status) add("status", `Status: ${filters.status}`, { status: defaults.status });
  if (filters.outreach !== defaults.outreach) add("outreach", `Outreach: ${filters.outreach}`, { outreach: defaults.outreach });
  if (filters.level !== defaults.level) add("level", `Level: ${filters.level}`, { level: defaults.level });
  if (filters.workplace !== defaults.workplace) {
    add("where", `Where: ${WORKPLACES[filters.workplace] ?? filters.workplace}`, { workplace: defaults.workplace });
  }
  if (filters.only !== defaults.only) add("only", `Only: ${filters.only}`, { only: defaults.only });
  if (filters.closed !== defaults.closed) add("closed", filters.closed ? "Closed: shown" : "Closed: hidden", { closed: defaults.closed });
  if (filters.repeats !== defaults.repeats) add("repeats", filters.repeats ? "Repeats: shown" : "Repeats: folded", { repeats: defaults.repeats });
  return chips;
}

function Matches({ applied }: { applied: boolean }) {
  const jobs = useJobs();
  const meta = useMeta();
  const route = useRoute();
  const picked = route.params.get("job");
  const foundParam = route.params.get("found");
  const summary = useSummary();
  const lastRun = useLatestRun(summary.data?.last_run ?? null);
  const defaults = applied ? { ...NO_FILTERS, closed: true, repeats: true } : { ...NO_FILTERS, found: "recent" };
  const preferences = applied ? "appliedFilters" : "jobFiltersV2";
  const [filters, setFilters] = useState<Filters>(() => {
    const saved = loadPrefs(preferences, applied ? defaults : { ...loadPrefs("jobFilters", defaults), found: "recent",
      status: "", outreach: "", only: "" });
    return foundParam && foundParam in FOUND_CHOICES ? { ...defaults, found: foundParam } : saved;
  });
  const [selected, setSelected] = useState<string | null>(picked);
  useEffect(() => { if (picked) setSelected(picked); }, [picked]);
  // A link to the latest run's matches works from this screen too.
  useEffect(() => { if (foundParam && foundParam in FOUND_CHOICES) setFilters((f) => ({ ...f, found: foundParam })); }, [foundParam]);
  useEffect(() => savePrefs(preferences, filters), [preferences, filters]);
  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  // Newest first unless you pick Best match, which is remembered.
  const [order, setOrder] = useState<"match" | "found">(() => (loadPrefs("jobOrder", { by: "found" }).by === "match" ? "match" : "found"));
  const orderBy = (by: "match" | "found") => { setOrder(by); savePrefs("jobOrder", { by }); };
  const { start, busy } = useRunActions();

  const cohort = useMemo(() => {
    const all = jobs.data ?? [];
    if (!applied) return all;
    return all.filter((j) => isApplication(j.status, j.applied, j.application_recorded) || j.key === picked);
  }, [jobs.data, applied, picked]);
  const shown = useMemo(() => {
    const words = filters.text.toLowerCase().split(/\s+/).filter(Boolean);
    const cutoff = Date.now() - 5 * 86_400_000;
    return cohort.filter((j) => {
      if (!filters.closed && !j.open && j.key !== picked) return false;
      if (!filters.repeats && j.same_as && j.key !== picked) return false;
      if (filters.regions.length && !filters.regions.includes(j.region)) return false;
      if (filters.level && j.level !== filters.level) return false;
      if (filters.status && j.status !== filters.status) return false;
      if (filters.outreach && (j.outreach || "None") !== filters.outreach) return false;
      if (filters.fit && (j.fit?.verdict ?? "none") !== filters.fit) return false;
      if (filters.workplace && j.workplace !== filters.workplace) return false;
      if (filters.only && ONLY[filters.only] && !ONLY[filters.only](j)) return false;
      if (filters.found === "recent" && j.key !== picked && !(j.notes || j.outreach || j.tailored)
        && j.found && Date.parse(j.found) < cutoff) return false;
      if (filters.found === "run" && !fromRun(j.found, lastRun)) return false;
      if (filters.found === "day" && !withinDay(j.found)) return false;
      if (!words.length) return true;
      const hay = `${j.title} ${j.company} ${j.locations.join(" ")} ${j.stack.join(" ")}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [cohort, filters, picked, lastRun]);

  // A posting you just opened shows as opened without waiting for the next refresh.
  const client = useQueryClient();
  useEffect(() => {
    const refresh = () => client.invalidateQueries({ queryKey: ["jobs"] });
    window.addEventListener("pf:opened", refresh);
    return () => window.removeEventListener("pf:opened", refresh);
  }, [client]);

  const editJob = useEditJob();
  const onEdit = editJob.mutate;
  const searchRef = useRef<HTMLInputElement>(null);
  const openJob = useCallback((key: string) => setSelected(key), []);
  const editStatus = useCallback((key: string, changes: JobEdit) => onEdit({ key, changes }), [onEdit]);
  useJobsKeyboard({
    label: applied ? "Applied jobs" : "Your matches",
    jobs: jobs.data ?? [],
    selected,
    onPeek: openJob,
    onEdit: editStatus,
    search: searchRef,
  });
  const [picks, setPicks] = useState<string[]>([]); // ticked, to look up or write to together
  const [writing, setWriting] = useState<string | null>(null); // the match the Message window is about
  // Convert state lives in convert.ts so leaving Jobs (Settings, etc.) does not drop the run.
  const convertState = useConvert();
  const converting = convertState.key;
  const ai = useAi();
  const consent = useClaudeConsent();
  const warnConvertSetup = useCallback(() => {
    if (ai.data && !ai.data.resume_tex_found) {
      toast("Upload a LaTeX resume (.tex) under Settings → Which jobs before converting.", "bad", {
        label: "Open Settings",
        run: () => go("settings", { tab: "jobs" }),
        persist: true,
      });
      return true;
    }
    if (ai.data && !ai.data.key_set) {
      toast("Set active an AI under Settings → Keys — Ollama is free locally (ollama.com), or use a cloud key.", "bad", {
        label: "Open Keys",
        run: () => go("settings", { tab: "keys" }),
        persist: true,
      });
      return true;
    }
    return false;
  }, [ai.data]);
  const openSavedResume = useCallback((saved: Pick<Tailored, "tex" | "pdf">, folder = false) => {
    const path = folder ? saved.tex : (saved.pdf || saved.tex);
    send("files/open", "POST", { path, folder })
      .catch((e) => toast(e instanceof Error ? e.message : folder ? "That folder didn't open." : "That file didn't open.", "bad"));
  }, []);
  const convertResume = useCallback(async (job: Job) => {
    if (warnConvertSetup()) return;
    if (!(await consent.ensure())) return;
    await convertOne(job, {
      openSaved: openSavedResume,
      after: async () => {
        await client.invalidateQueries({ queryKey: ["jobs"] });
        client.invalidateQueries({ queryKey: ["ai"] });
        client.invalidateQueries({ queryKey: ["job-details", job.key] });
        setSelected(job.key);
      },
    });
  }, [warnConvertSetup, consent, client, openSavedResume]);
  const convertPicked = useCallback(async (jobs: Job[]) => {
    if (!jobs.length) return;
    if (warnConvertSetup()) return;
    if (!(await consent.ensure())) return;
    const left = ai.data ? Math.max(0, (ai.data.limit || 0) === 0 ? jobs.length : ai.data.limit - ai.data.used) : jobs.length;
    if (ai.data?.limit && left < jobs.length) {
      toast(`Only ${left} AI request${left === 1 ? "" : "s"} left this month. Tick fewer jobs, or raise the limit under Settings → Claude and email → Model.`, "bad");
      return;
    }
    await convertMany(jobs, {
      openSaved: openSavedResume,
      after: async () => {
        await client.invalidateQueries({ queryKey: ["jobs"] });
        client.invalidateQueries({ queryKey: ["ai"] });
        setPicks([]);
      },
    });
  }, [warnConvertSetup, consent, ai.data, client, openSavedResume]);
  const convertProgressLabelText = convertProgressLabel(convertState);
  const convertShare = convertState.batch
    ? Math.min(0.99, (convertState.batch.current - 1 + convertState.soft) / convertState.batch.total)
    : converting
      ? convertState.soft
      : null;
  // The Fit column is for Claude's fit check; it shows only once some job has one.
  const withFit = Boolean(jobs.data?.some((j) => j.fit));
  const openTailoredResume = useCallback(async (job: Job) => {
    try {
      const details = await api<JobDetailsData>(`jobs/details?key=${encodeURIComponent(job.key)}`);
      if (!details.tailored) {
        setSelected(job.key);
        toast("No converted resume for this job yet.", "info");
        return;
      }
      // Resume column Open shows the tailored-resumes folder, not the .tex itself.
      openSavedResume(details.tailored, true);
      setSelected(job.key);
    } catch (e) {
      toast(e instanceof Error ? e.message : "That folder didn't open.", "bad");
    }
  }, [openSavedResume]);
  const columns = useMemo(
    () => jobColumns(meta.data, lastRun, (key, changes) => onEdit({ key, changes }), setWriting, withFit, picks, setPicks, {
      onConvert: convertResume,
      onOpen: openTailoredResume,
      convertingKey: converting,
      ready: Boolean(ai.data?.key_set && ai.data?.resume_tex_found),
      missingTex: Boolean(ai.data && !ai.data.resume_tex_found),
    }),
    [meta.data, lastRun, onEdit, withFit, picks, convertResume, openTailoredResume, converting, ai.data],
  );
  const pickedJobs = useMemo(() => {
    const selectedKeys = new Set(picks);
    return shown.filter((j) => selectedKeys.has(j.key));
  }, [shown, picks]);
  const job = jobs.data?.find((j) => j.key === selected) ?? null;
  const about = jobs.data?.find((j) => j.key === writing) ?? null;
  const chips = filterChips(filters, defaults, set);
  const closeMessage = useCallback(() => setWriting(null), []);
  const close = () => {
    setSelected(null);
    if (picked) go(applied ? "applied" : "jobs");
  };

  return (
    <>
      {consent.dialog}
      {!applied && <ScoreUnscored />}
      <div className={`jobs-workspace ${job ? "has-inspector" : ""}`}>
      <div className="jobs-main">
      <div className="toolbar" role="search">
        <SearchInput inputRef={searchRef} value={filters.text} onChange={(text) => set({ text })} label={applied ? "Search applications" : "Search your matches"}
          placeholder="Title, company, place or stack" />
        <PillSelect label="Found" value={filters.found} onChange={(found) => set({ found })} options={Object.keys(FOUND_CHOICES)}
          labels={FOUND_CHOICES} any="Any time" />
        <RegionFilter regions={meta.data?.regions.map((r) => r.name) ?? []} value={filters.regions} onChange={(regions) => set({ regions })} />
        <PillSelect label="Fit" value={filters.fit} onChange={(fit) => set({ fit })} options={Object.keys(FIT_CHOICES)} labels={FIT_CHOICES} />
        <PillSelect label="Status" value={filters.status} onChange={(status) => set({ status })}
          options={(meta.data?.statuses ?? APPLICATION_STATUSES).filter((status) => status === "Skipped" || isApplication(status) === applied)} />
        <PillSelect label="Outreach" value={filters.outreach} onChange={(outreach) => set({ outreach })}
          options={["None", ...(meta.data?.outreach ?? [])]} />
        <MoreFilters filters={filters} set={set} />
        <span className="toolbar-end">
          <span className="segmented" role="group" aria-label="Order">
            <button aria-pressed={order === "found"} onClick={() => orderBy("found")}>Newest</button>
            <button aria-pressed={order === "match"} onClick={() => orderBy("match")}>Best match</button>
          </span>
          {jobs.data && <span className="num">{n(shown.length)} of {n(filters.closed ? cohort.length : cohort.filter((j) => j.open).length)}</span>}
        </span>
      </div>
      <ActiveFilterStrip chips={chips} onClear={() => setFilters(defaults)} />
      {jobs.data && <LookingUp jobs={jobs.data} />}
      {jobs.data && <PickBar shown={shown} picked={pickedJobs} setPicked={setPicks}
        onConvertPicked={convertPicked} converting={Boolean(converting)}
        convertingLabel={convertProgressLabelText ?? undefined} />}
      {converting && convertProgressLabelText && (
        <div className="notice info convert-progress" role="status" aria-live="polite">
          <Icon name="info" size={20} />
          <div className="convert-progress-body">
            <span>
              {convertProgressLabelText}…
              {convertShare != null ? ` ${Math.round(convertShare * 100)}%.` : ""} About a minute each.
            </span>
            <LineProgress share={convertShare} label={convertProgressLabelText} />
          </div>
        </div>
      )}
      <ErrorNote error={jobs.error} />
      {!jobs.data ? !jobs.error && <TableSkeleton label="Loading your matches" slow="The first time after an update takes longer, because every saved job description is read again." /> : shown.length === 0 ? (
        cohort.length ? (
          <Empty title="Nothing fits these filters"
            action={<button className="button" onClick={() => setFilters(defaults)}>Clear filters</button>}>
            Clear a filter, or turn on Show closed under More.
          </Empty>
        ) : applied ? (
          <Empty title="No applications yet" action={<button className="button" onClick={() => go("jobs")}>See matches</button>}>
            Mark a match as applied and it appears here too; it stays on Your matches so nothing disappears.
          </Empty>
        ) : (
          <Empty title="No matches yet"
            action={<button className="button primary" onClick={() => start("full")} disabled={busy}>Run now</button>}>
            Matches appear here after a run finds postings that fit your settings.
          </Empty>
        )
      ) : (
        <Table key={order} label={applied ? "Applied jobs" : "Your matches"} data={shown} columns={columns} rowKey={(j) => j.key} selected={selected}
          onOpen={(j) => setSelected(j.key)} initialSort={[{ id: order, desc: true }]} paged keys="page"
          rowClass={(j) => (j.open ? "" : "is-closed")} />
      )}
      </div>
      <QuickView open={Boolean(job)} onClose={close} title={job?.title ?? ""}
        sub={job ? [job.company, job.region, job.posted ? `posted ${ago(job.posted)}` : `found ${ago(job.found)}`].join(" · ") : null}
        foot={job && <JobFoot job={job} meta={meta.data} onEdit={(changes) => onEdit({ key: job.key, changes })} />}>
        {job && <JobDetails job={job} onEdit={(changes) => onEdit({ key: job.key, changes })} onMessage={() => setWriting(job.key)} />}
      </QuickView>
      </div>
      {about && <MessageDialog key={about.key} job={about} onClose={closeMessage} />}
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
  const side = usePopSide(box, open);
  return (
    <div className={`filter-pop ${side}`} ref={box}>
      <span className="pill-select">
        More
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

function StatusSelect({ job, meta, onEdit, reveal = false }: { job: Job; meta?: Meta; onEdit: (c: JobEdit) => void; reveal?: boolean }) {
  return (
    <ApplicationStatus variant="triage" reveal={reveal} title={job.title} status={job.status} choices={meta?.statuses}
      onChange={(status) => onEdit({ status })} />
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

type ConvertResume = {
  onConvert: (job: Job) => void;
  onOpen: (job: Job) => void;
  convertingKey: string | null;
  ready: boolean;
  missingTex: boolean;
};

function jobColumns(meta: Meta | undefined, lastRun: string | null, onEdit: (key: string, c: JobEdit) => void,
  onMessage: (key: string) => void, withFit: boolean, picks: string[], setPicks: (keys: string[]) => void,
  convert: ConvertResume): AppColumnDef<Job, any>[] { // eslint-disable-line @typescript-eslint/no-explicit-any
  return [
    {
      id: "pick", size: 40, enableSorting: false,
      header: ({ table }) => {
        const keys = table.getRowModel().rows.map((r) => r.original.key);
        const on = keys.filter((k) => picks.includes(k)).length;
        return (
          <label className="pick" title="Tick every job on this page">
            <input type="checkbox" aria-label="Tick every job on this page" checked={on > 0 && on === keys.length}
              ref={(box) => { if (box) box.indeterminate = on > 0 && on < keys.length; }}
              onChange={(e) => setPicks(e.target.checked ? [...new Set([...picks, ...keys])] : picks.filter((k) => !keys.includes(k)))} />
          </label>
        );
      },
      cell: (c) => {
        const { key, title, company } = c.row.original;
        return (
          <label className="pick">
            <input type="checkbox" aria-label={`Tick ${title} at ${company}`} checked={picks.includes(key)}
              onChange={(e) => setPicks(e.target.checked ? [...picks, key] : picks.filter((k) => k !== key))} />
          </label>
        );
      },
    },
    {
      id: "found", header: "Found", accessorFn: (j) => j.found ?? "", size: 112,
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
      id: "company", header: "Company", accessorFn: (j) => j.company.toLowerCase(), size: 152,
      cell: (c) => (
        <span className="cell-stack" title={c.row.original.score ? `Company signal ${c.row.original.score}, a rough read of its public facts` : undefined}>
          <span className="cell-main">{c.row.original.company}</span>
          <span className="cell-sub">{c.row.original.region}</span>
        </span>
      ),
    },
    {
      id: "match", header: "Match", accessorFn: (j) => j.rank?.score ?? -99, size: 128, sortDescFirst: true,
      cell: (c) => <MatchCell job={c.row.original} />,
    },
    ...(withFit ? [{
      id: "fit", header: "Fit", accessorFn: (j: Job) => j.fit?.score ?? -1, size: 124, sortDescFirst: true,
      cell: (c: { row: { original: Job } }) => <FitBadge fit={c.row.original.fit} />,
    }] : []),
    {
      id: "pay", header: "Pay", accessorFn: (j) => j.pay?.max ?? -1, size: 148, sortDescFirst: true, meta: { num: true },
      cell: (c) => {
        const pay = c.row.original.pay;
        const compact = formatCompactPay(pay);
        return (
          <span className="cell-stack pay-cell" title={pay?.text || undefined}>
            <span className={`cell-main num pay-range ${pay ? "" : "is-missing"}`}>{compact.range}</span>
            {compact.unit ? <span className="cell-sub pay-unit">{compact.unit}</span> : null}
          </span>
        );
      },
    },
    {
      id: "status", header: "Status", accessorKey: "status", size: 188,
      cell: (c) => <StatusSelect job={c.row.original} meta={meta} onEdit={(ch) => onEdit(c.row.original.key, ch)} />,
    },
    {
      id: "outreach", header: "Outreach", accessorKey: "outreach", size: 124,
      cell: (c) => <OutreachSelect quiet job={c.row.original} meta={meta} onEdit={(ch) => onEdit(c.row.original.key, ch)} />,
    },
    {
      id: "convert", header: "Resume", size: 168, enableSorting: false,
      cell: (c) => {
        const job = c.row.original;
        const busy = convert.convertingKey === job.key;
        return (
          <span className="resume-cell">
            {job.tailored && !busy && (
              <>
                <button
                  type="button"
                  className="text-button convert-resume"
                  title="Open the folder with the converted resume"
                  aria-label={`Open folder with converted resume for ${job.title}`}
                  onClick={(e) => { e.stopPropagation(); convert.onOpen(job); }}
                >
                  Open
                </button>
                <span className="resume-cell-sep" aria-hidden="true" />
              </>
            )}
            <button
              type="button"
              className={`text-button convert-resume ${convert.missingTex ? "needs-tex" : ""}`}
              disabled={busy || (Boolean(convert.convertingKey) && !busy)}
              title={convert.missingTex
                ? "Needs a LaTeX resume (.tex) under Settings → Which jobs"
                : job.tailored
                  ? "Convert your resume again for this posting"
                  : "Rewrite your LaTeX resume for this posting"}
              aria-label={convert.missingTex
                ? `Convert resume for ${job.title} (needs a .tex upload)`
                : `${job.tailored ? "Convert resume again" : "Convert resume"} for ${job.title}`}
              onClick={(e) => { e.stopPropagation(); convert.onConvert(job); }}
            >
              {busy ? "Converting…" : convert.missingTex ? (
                <><Icon name="alert" size={13} /> Convert</>
              ) : job.tailored ? "Convert again" : "Convert"}
            </button>
          </span>
        );
      },
    },
    {
      id: "recruiter", header: "Recruiter", size: 104, sortDescFirst: true,
      accessorFn: (j) => (j.recruiter?.state === "found" ? 2 : j.recruiter ? 0 : 1),
      cell: (c) => <RecruiterCell job={c.row.original} onMessage={() => onMessage(c.row.original.key)} />,
    },
  ];
}

/** The sheet's foot: the one thing to do next, anchored low, and where the application stands. */
function JobFoot({ job, meta, onEdit }: { job: Job; meta?: Meta; onEdit: (c: JobEdit) => void }) {
  return (
    <>
      <External href={job.url} className="button primary" log={{ key: job.key, place: "job details" }}>Open the posting <Icon name="external" /></External>
      <StatusSelect reveal job={job} meta={meta} onEdit={onEdit} />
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
        <span>You added it yourself. It was held back because: {job.nominated}.</span>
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

function JobDetails({ job, onEdit, onMessage }: { job: Job; onEdit: (c: JobEdit) => void; onMessage: () => void }) {
  const [notes, setNotes] = useState(job.notes);
  useEffect(() => setNotes(job.notes), [job.key, job.notes]);
  const notesChanged = notes !== job.notes;
  const description = useQuery({
    queryKey: ["description", job.key],
    queryFn: () => api<{ text: string | null; gaps?: GapBrief }>(`description?key=${encodeURIComponent(job.key)}`),
    staleTime: Infinity,
  });
  return (
    <div className="details">
      <FitPanel job={job} />
      <WhyMatched job={job} />
      <MatchReasons job={job} />
      <GapList gaps={description.data?.gaps} />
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
      <RecruiterPanel job={job} onMessage={onMessage} />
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
      const result = await send<Fit | Tailored>(`jobs/${what}?key=${encodeURIComponent(job.key)}`, "POST");
      await client.invalidateQueries({ queryKey: ["jobs"] });
      client.invalidateQueries({ queryKey: ["ai"] });
      client.invalidateQueries({ queryKey: ["job-details", job.key] });
      if (what === "fit") {
        toast(`Fit scored for ${job.title}.`, "good");
      } else {
        const saved = result as Tailored;
        const name = (saved.pdf || saved.tex).split("/").pop() || saved.tex;
        const tip = saved.overleaf || saved.problem;
        toast(
          tip
            ? `Converted resume saved for ${job.company} as ${name}. ${tip}`
            : `Converted resume saved for ${job.company} as ${name}.`,
          tip && !saved.pdf ? "bad" : "good",
          {
            label: saved.pdf ? "Open PDF" : "Open resume",
            run: () => {
              send("files/open", "POST", { path: saved.pdf || saved.tex })
                .catch((e) => toast(e instanceof Error ? e.message : "That file didn't open.", "bad"));
            },
          },
        );
      }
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
            ? "Set active an AI in Settings → Keys — free via Ollama (ollama.com) or a cloud key — then Pathfinder scores how well each match fits your resume."
            : "The active AI reads the posting and your resume and says Apply, Stretch or Skip, with what you have and what's missing."}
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
          <p className="t-body-s secondary">Made {new Date(t.at).toLocaleDateString()}
            {t.provider || t.model ? <> with {[t.provider, t.model].filter(Boolean).join(" · ")}</> : null}. {t.notes}</p>
          <p className="hint saved-path">Saved as <code>{t.tex}</code>{t.pdf ? <> and <code>{t.pdf}</code></> : null}
            {t.pages ? <> · {t.pages} page{t.pages === 1 ? "" : "s"}</> : null}</p>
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
            ? "Upload your LaTeX resume (.tex) in Settings, under Which jobs, and the active AI retargets headline and skills for this posting."
            : "The active AI keeps your uploaded page count and bullet wording, retargets headline and skills for this posting, and saves a .tex (and a PDF when LaTeX is installed)."}
        </p>
      )}
      <div className="file-actions convert-actions">
        <button className="button small" onClick={run} disabled={busy || !ready}
          title={ai.data && !ai.data.resume_tex_found ? "Upload a LaTeX resume (.tex) under Settings → Which jobs first" : undefined}>
          {busy ? "Writing your resume, about a minute" : t ? "Convert again" : "Convert resume"}
        </button>
        {busy && <LineProgress share={null} label="Writing your resume" />}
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
  const [span, setSpan] = useState<"recent" | "all">("recent");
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
      q: debounced.q, where: debounced.where, status, page: String(page), size: String(size), days: span === "recent" ? "5" : "0",
    })}`),
    placeholderData: keepPreviousData,
  });
  const data = postings.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / size)) : 1;
  const postingChips: FilterChip[] = [];
  if (q) postingChips.push({ id: "q", label: `Title: ${q}`, onRemove: () => setQ("") });
  if (where) postingChips.push({ id: "where", label: `Location: ${where}`, onRemove: () => setWhere("") });
  if (status !== "open") postingChips.push({
    id: "status", label: `Status: ${status === "closed" ? "Closed" : "All"}`,
    onRemove: () => { setStatus("open"); setPage(1); },
  });
  if (span !== "recent") postingChips.push({
    id: "span", label: "First seen: Any time", onRemove: () => { setSpan("recent"); setPage(1); },
  });
  const clearPostings = () => { setQ(""); setWhere(""); setStatus("open"); setSpan("recent"); setPage(1); };

  const columns = useMemo<AppColumnDef<PostingPage["rows"][number], any>[]>(() => [ // eslint-disable-line @typescript-eslint/no-explicit-any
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
          {([["recent", "Last 5 days"], ["all", "Any time"]] as const).map(([v, label]) => (
            <button key={v} aria-pressed={span === v} onClick={() => { setSpan(v); setPage(1); }}>{label}</button>
          ))}
        </div>
        <span className="toolbar-end">{data && <span className="num">{plural(data.total, "posting")}, newest first</span>}</span>
      </div>
      <ActiveFilterStrip chips={postingChips} onClear={clearPostings} />
      <p className="hint" style={{ marginBottom: 16 }}>Shows postings first seen in the last five days by default.
        Choose Any time to see older saved postings. Applications stay in the Applied tab.</p>
      <ErrorNote error={postings.error} />
      {!data ? <TableSkeleton label="Loading saved postings" /> : data.rows.length ? (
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
