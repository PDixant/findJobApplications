import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, type Run, type RunMode } from "../api";
import { setRun, toast, useLive } from "../live";
import { n, plural, when } from "../format";
import { Icon, Jewels, LineProgress, useDismiss } from "./bits";
import { checkBeforeRun } from "./Update";
import { go } from "../router";

export const PHASES: Record<string, string> = {
  starting: "Starting",
  search: "Searching the web for new companies",
  career_pages: "Finding job boards for companies with none",
  explore: "Checking companies from the open list",
  metrics: "Updating company signals",
  boards: "Reading job boards",
  postings: "Saving the postings",
  filter: "Finding your matches",
  export: "Writing all_postings.csv",
  save: "Saving your tracker",
  cancelling: "Stopping after the boards being read now",
};

/** What each step is called while it happens and once it's done. */
const STEP: Record<string, { doing: string; done: string }> = {
  search: { doing: "Searching the web for new companies", done: "Searched the web for new companies" },
  career_pages: { doing: "Finding job boards for companies with none", done: "Looked for job boards" },
  explore: { doing: "Checking companies from the open list", done: "Checked companies from the open list" },
  metrics: { doing: "Updating company signals", done: "Updated company signals" },
  boards: { doing: "Reading job boards", done: "Checked the job boards" },
  postings: { doing: "Saving the postings the boards listed", done: "Saved the postings" },
  filter: { doing: "Finding your matches", done: "Found your matches" },
  export: { doing: "Writing all_postings.csv", done: "Wrote all_postings.csv" },
  save: { doing: "Saving your tracker", done: "Saved your tracker" },
};
/** Steps after the boards: the run can't be stopped any more, it is finishing up. */
export const FINISHING = ["postings", "filter", "export", "save"];

export type Step = { id: string; label: string; state: "done" | "doing" | "todo" };

/** The run's steps in order: the ones it has been through, then the ones still to come. */
export function runSteps(run: Run, seen: string[], step: { name: string; done: number; total: number } | null = null): Step[] {
  const tail = run.mode === "refilter" ? ["filter", "export", "save"] : run.mode === "scores" ? ["metrics"]
    : ["boards", "postings", "filter", "export", "save"];
  const shown = (s: string) => s in STEP && (s !== "metrics" || run.mode === "scores");
  const current = run.phase === "cancelling" ? "boards" : run.phase;
  const order = [...seen.filter(shown)];
  if (shown(current) && !order.includes(current)) order.push(current);
  for (const s of tail) if (!order.includes(s)) order.push(s);
  const at = order.indexOf(current);
  return order.map((id, i) => ({
    id,
    state: at === -1 ? "todo" : i < at ? "done" : i === at ? "doing" : "todo",
    label: i < at && id === "boards" && run.total ? `Checked ${n(run.total)} job boards` : i < at ? STEP[id].done
      : i === at && step?.name === id && step.total ? `${STEP[id].doing} (${n(step.done)} of ${n(step.total)})` : STEP[id].doing,
  }));
}

export function phaseText(run: Run) {
  if (run.cancelled && !FINISHING.includes(run.phase)) return PHASES.cancelling;
  return PHASES[run.phase] ?? "Working";
}

/** The steps as a short list: done ones ticked, the current one lit, the rest waiting. */
export function RunSteps({ steps }: { steps: Step[] }) {
  return (
    <ol className="run-steps" aria-label="Steps of this run">
      {steps.map((s) => (
        <li key={s.id} className={`run-step is-${s.state}`} aria-current={s.state === "doing" ? "step" : undefined}>
          <span className="run-step-mark">{s.state === "doing" ? <Jewels lit /> : <Icon name={s.state === "done" ? "check" : "dash"} />}</span>
          {s.label}
        </li>
      ))}
    </ol>
  );
}

/** How long the rest of the boards should take, once enough are read to judge. */
export function timeLeft(done: number, total: number, since: number | null): string {
  if (!since || done < 20 || done >= total) return "";
  const left = ((Date.now() - since) / done) * (total - done);
  const mins = Math.round(left / 60000);
  return mins < 1 ? "under a minute left" : `about ${mins} min left`;
}

// Runs that read every board first ask whether a newer Pathfinder is out (see checkBeforeRun).
const CHECK_FIRST: RunMode[] = ["full", "since", "search"];

export function useRunActions() {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  async function start(mode: RunMode, company?: string) {
    setBusy(true);
    try {
      if (CHECK_FIRST.includes(mode)) {
        setChecking(true);
        const choice = await checkBeforeRun(client, mode);
        setChecking(false);
        if (choice !== "run") return;  // cancelled, or updating (the new version starts the run)
      }
      setRun(await api<Run>("runs", { method: "POST", body: JSON.stringify({ mode, company }) }));
    } catch (e) {
      toast(e instanceof Error ? e.message : "The run didn't start.", "bad");
    } finally {
      setChecking(false);
      setBusy(false);
    }
  }
  async function cancel() {
    setBusy(true);
    try {
      setRun(await api<Run>("runs/current", { method: "DELETE" }));
    } catch (e) {
      toast(e instanceof Error ? e.message : "The run didn't stop.", "bad");
    } finally {
      setBusy(false);
    }
  }
  return { start, cancel, busy, checking };
}

const OTHER_RUNS: { mode: RunMode; label: string; what: string }[] = [
  { mode: "refilter", label: "Re-filter saved postings", what: "Applies your current settings to postings already saved. Makes no requests." },
  { mode: "search", label: "Search the web, then run", what: "Looks for companies you don't watch yet, then reads every board." },
  { mode: "since", label: "Run and list what's new", what: "Reads every board, then lists what appeared since your last check." },
];

/** The run, low in the side nav on every screen: start one, or see how far it has got and stop it. */
export function RunControls({ lastRun, busyElsewhere }: { lastRun: string | null; busyElsewhere: boolean }) {
  const { run, boardsStartedAt, phases, step } = useLive();
  const { start, cancel, busy, checking } = useRunActions();
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, menu, () => setMenu(false));
  const running = run?.status === "running";

  if (running) {
    const boards = run.phase === "boards" && run.total ? run.total : 0;
    const finishing = FINISHING.includes(run.phase);
    const steps = runSteps(run, phases, step);
    const at = steps.findIndex((s) => s.state === "doing");
    const note = boards
      ? [`${n(run.done)} of ${n(boards)}`, timeLeft(run.done, boards, boardsStartedAt)].filter(Boolean).join(", ")
      : at >= 0 ? `Step ${at + 1} of ${steps.length}` : run.source === "schedule" ? "Your scheduled run" : run.label;
    return (
      <div className="run-box" role="status" aria-live="polite">
        <div className="run-box-status">
          <span className="run-box-phase">{phaseText(run)}</span>
          <span className="run-box-note num">{note}</span>
          {run.new.length > 0 && <span className="run-box-note">{plural(run.new.length, "new match", "new matches")} so far</span>}
        </div>
        <LineProgress share={boards && !run.cancelled ? run.done / boards : null} label="Run progress" />
        {finishing ? (
          <span className="run-box-note">The boards are read. Finishing up, which can't be stopped now.</span>
        ) : (
          <button className="button small wide" onClick={cancel} disabled={busy || run.cancelled}>
            {run.cancelled ? "Stopping" : "Cancel run"}
          </button>
        )}
      </div>
    );
  }

  if (busyElsewhere) {
    return (
      <div className="run-box" role="status">
        <div className="run-box-status">
          <span className="run-box-phase">A run is going elsewhere</span>
          <span className="run-box-note">In a terminal or the scheduled task. This window refreshes when it ends.</span>
        </div>
        <LineProgress share={null} label="A run elsewhere" />
      </div>
    );
  }

  return (
    <div className="run-box" ref={box}>
      <span className="run-box-note">{lastRun ? `Last run ${when(lastRun)}` : "No runs yet"}</span>
      <button className="button paint wide" onClick={() => start("full")} disabled={busy}>
        {checking ? "Checking for updates" : "Run now"}
      </button>
      <div className="run-more">
        <button className="text-button" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>Other ways to run</button>
        {menu && (
          <div className="popover" role="menu">
            {OTHER_RUNS.map((r) => (
              <button key={r.mode} className="menu-item" role="menuitem" disabled={busy}
                onClick={() => { setMenu(false); start(r.mode); }}>
                {r.label}<small>{r.what}</small>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}


/** The run in a corner: what it's doing and how far it has got, on every screen but Today (where the
 *  full panel is). Clicking it goes to Today. The window title says it too. */
export function RunPill({ hidden }: { hidden: boolean }) {
  const { run, boards, step } = useLive();
  const running = run?.status === "running";
  const done = Object.keys(boards).length;
  const share = !running ? null
    : run.phase === "boards" && run.total ? done / run.total
    : step && step.name === run.phase && step.total ? step.done / step.total : null;
  const pct = share == null ? null : Math.round(Math.min(1, share) * 100);
  useEffect(() => {
    const base = "Pathfinder";
    document.title = running ? `${pct != null ? `${pct}% ` : ""}${phaseText(run)} | ${base}` : base;
    return () => { document.title = base; };
  }, [running, pct, run]);
  if (!running || hidden) return null;
  const counts = run.phase === "boards" && run.total ? `${n(done)} of ${n(run.total)}`
    : step && step.name === run.phase && step.total ? `${n(step.done)} of ${n(step.total)}` : null;
  return (
    <button className="run-pill" onClick={() => go("dashboard")} title="See this run on Today">
      <span className="run-pill-text"><Jewels lit /> {phaseText(run)}{counts && <span className="num quiet"> {counts}</span>}</span>
      <LineProgress share={share} label={phaseText(run)} />
    </button>
  );
}
