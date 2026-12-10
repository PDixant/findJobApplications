import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, send } from "../api";
import { Confirm, External, useTip } from "../components/bits";
import { n, when } from "../format";
import { toast } from "../live";
import { go } from "../router";

/** Where to look for a company yourself: its home page, or a web search when that isn't known. */
export function siteFor(c: { company: string; home_page: string }) {
  return c.home_page || `https://www.google.com/search?q=${encodeURIComponent(`${c.company} careers`)}`;
}

// Finding companies: how many new companies web search turned up each day, and what every search
// found on its last run. A drop shows at once, and a search that finds nothing can be removed with
// evidence (Settings, Finding companies, Remove).

type Day = { day: string; added: number; boards: number; queries: number; runs: number };
type Search = { query: string; mine: boolean; queries: number; boards: number; added: number };
type Hit = { url: string; title: string; board: string; outcome: "added" | "watched" | "repeat" | "not_board"; company?: string };
type Scored = {
  query: string; retired: string | null; retired_at: string | null; runs: number; results: number; boards: number;
  new: number; overlap: number; matches: number; companies: string[]; last: { at: string; results: Hit[] } | null;
  queries: number; readable: number; open_matches: number; good: number; opened: number; applied: number;
  last_match: string | null; first_run: string | null;
};
type Missing = { company: string; region: string; reason: "no_page" | "no_jobs"; why: string; system: string;
  looked_up: string; careers_url: string; home_page: string };
type Discovery = {
  days: Day[];
  last: { at: string; provider: string; queries: number; boards: number; added: number; failed: string; searches: Search[] } | null;
  last_skip: { at: string; reason: "no_key" | "limit" | "no_searches" } | null;
  enabled: boolean; used: number; limit: number;
  explore?: { enabled: boolean; per_run: number; checked: number; total: number; kept: number; last_run: string | null };
  searches?: Scored[]; judge_after?: number; remove_weak?: boolean;
};

const OUTCOME: Record<Hit["outcome"], string> = {
  added: "Added", watched: "Already watched", repeat: "In an earlier search", not_board: "Not a job board",
};

const SKIP: Record<string, string> = {
  no_key: "The last search didn't run: there's no search key. Add one in Settings, Keys.",
  limit: "The last search didn't run: this month's search limit is used up. Raise it in Settings, Finding companies.",
  no_searches: "The last search didn't run: there are no searches to send. Pick job sites in Settings, Finding companies.",
};

const plural = (count: number, one: string, many = `${one}s`) => `${n(count)} ${count === 1 ? one : many}`;
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** The query with its site: part shortened, so the titles it asks for are what you read first. */
function shortQuery(q: string) {
  const sites = [...q.matchAll(/site:([\w.-]+)/g)].map((m) => m[1].replace(/^(jobs|apply|boards)\./, "").split(".")[0]);
  const rest = q.replace(/\(?\s*site:[\w.-]+(\s+OR\s+site:[\w.-]+)*\s*\)?/, "").replace(/intitle:/g, "").replace(/"/g, "").trim();
  return { sites: sites.join(", "), rest };
}

export function FindingCompanies() {
  const d = useQuery({ queryKey: ["discovery"], queryFn: () => api<Discovery>("discovery"), staleTime: 60_000 });
  const tip = useTip();
  if (!d.data) return null;
  if (!d.data.enabled) return <><OtherSources data={d.data} /><MissingBoards card /></>;
  const { days, last, last_skip } = d.data;
  const total = days.reduce((s, x) => s + x.added, 0);
  const max = Math.max(1, ...days.map((x) => x.added));
  const skipNewer = last_skip && (!last || last_skip.at > last.at);
  return (
    <section className="card finding" aria-labelledby="finding-title">
      <div className="finding-head">
        <div>
          <h2 id="finding-title">Finding new companies</h2>
          <p className="hint">{plural(total, "new company", "new companies")} from web search in the last 30 days.
            {" "}{n(d.data.used)} of {n(d.data.limit)} searches used this month.</p>
        </div>
        <button className="text-button" onClick={() => go("settings", { tab: "search" })}>Change searches</button>
      </div>
      {skipNewer && <p className="notice info finding-skip">{SKIP[last_skip.reason]}</p>}
      <figure className="weeks finding-chart">
        <figcaption className="sr-only">New companies a day</figcaption>
        <div className="week-bars days" onMouseLeave={tip.hide} style={{ gridTemplateColumns: `repeat(${days.length}, 1fr)` }}>
          {days.map((x) => (
            <div key={x.day} className="week"
              onMouseMove={(e) => tip.show(e, x.runs
                ? <><strong>{plural(x.added, "new company", "new companies")}</strong>{day(x.day)}: {plural(x.boards, "job board")} in the results, {plural(x.queries, "search", "searches")}</>
                : <><strong>No search</strong>{day(x.day)}</>)}>
              {x.added > 0 && <div className="week-bar" style={{ height: `${(x.added / max) * 100}%` }} />}
              {x.runs > 0 && x.added === 0 && <div className="week-tick" />}
            </div>
          ))}
        </div>
        <div className="week-axis" aria-hidden="true"><span>{day(days[0].day)}</span><span>Today</span></div>
        <table className="sr-only">
          <caption>New companies a day</caption>
          <tbody>{days.map((x) => <tr key={x.day}><th>{day(x.day)}</th><td>{x.added}</td></tr>)}</tbody>
        </table>
        {tip.node}
      </figure>
      {last?.failed && <p className="hint">The last search stopped early: {last.failed}</p>}
      <SearchScores data={d.data} />
      <OtherSources data={d.data} inside />
      <MissingBoards />
    </section>
  );
}

/** How each search is doing over all its runs, what it found last time, and the ones Pathfinder took out. */
function SearchScores({ data }: { data: Discovery }) {
  const client = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const all = data.searches ?? [];
  const running = all.filter((s) => !s.retired);
  const retired = all.filter((s) => s.retired);
  if (!all.length) return null;
  const judge = data.judge_after ?? 6;

  async function bringBack(query: string) {
    setBusy(query);
    try {
      await send("search/bring-back", "POST", { query });
      await client.invalidateQueries({ queryKey: ["discovery"] });
      client.invalidateQueries({ queryKey: ["search-queries"] });
      toast("That search runs again, and gets a fresh start.", "good");
    } catch (e) {
      toast(e instanceof Error ? e.message : "That didn't save. Try again.", "bad");
    } finally {
      setBusy(null);
    }
  }

  return (
    <details className="finding-last">
      <summary>How each search is doing ({n(running.length)} running{retired.length ? `, ${n(retired.length)} taken out` : ""})</summary>
      <SearchTotals searches={running} />
      <p className="hint">
        Each search, from the companies it added to the jobs you went for. <strong>Readable</strong>: companies Pathfinder
        can read jobs from. <strong>Good</strong>: matches scored Good or Strong. <strong>Opened</strong> and <strong>Applied</strong>:
        matches you opened from Pathfinder, and ones you marked Applied or later, so marking them keeps this honest.{" "}
        {data.remove_weak
          ? `A search with no new companies in ${judge} runs, or whose companies haven't had a job for you in ${judge * 2}, is taken out. You can bring it back below.`
          : "Searches aren't taken out automatically (Settings, Finding companies)."}
      </p>
      <div className="table-wrap">
        <table className="data compact search-scores">
          <thead><tr><th>Search</th><th className="num-col">Runs</th><th className="num-col">New companies</th>
            <th className="num-col">Readable</th><th className="num-col">Matches</th><th className="num-col">Good</th>
            <th className="num-col">Opened</th><th className="num-col">Applied</th><th><span className="sr-only">Results</span></th></tr></thead>
          <tbody>
            {[...running].sort((a, b) => b.good - a.good || b.matches - a.matches || b.new - a.new).map((s) => {
              const q = shortQuery(s.query);
              return (
                <ScoreRow key={s.query} s={s} open={open === s.query} onToggle={() => setOpen(open === s.query ? null : s.query)}>
                  <td title={s.query}><span className="finding-sites">{q.sites || "Yours"}</span> {q.rest}</td>
                  <td className="num-col">{n(s.runs)}</td>
                  <td className="num-col">{n(s.new)}</td>
                  <td className="num-col" title={s.new ? `${Math.round((s.readable / s.new) * 100)}% of the companies it added` : undefined}>{n(s.readable)}</td>
                  <td className="num-col">{n(s.matches)}</td>
                  <td className="num-col">{n(s.good)}</td>
                  <td className="num-col">{n(s.opened)}</td>
                  <td className="num-col">{n(s.applied)}</td>
                </ScoreRow>
              );
            })}
          </tbody>
        </table>
      </div>
      {retired.length > 0 && (
        <div className="retired-searches">
          <h3>Taken out for not paying off</h3>
          <ul>
            {retired.map((s) => (
              <li key={s.query}>
                <code>{s.query}</code>
                <span className="hint">{s.retired}{s.retired_at ? ` (${when(s.retired_at)})` : ""}.</span>
                <button type="button" className="text-button" disabled={busy === s.query} onClick={() => bringBack(s.query)}>Bring back</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}

/** Every running search together: what web search has brought you so far. */
function SearchTotals({ searches }: { searches: Scored[] }) {
  const sum = (k: keyof Scored) => searches.reduce((t, s) => t + (Number(s[k]) || 0), 0);
  const added = sum("new");
  if (!added) return null;
  const steps: [string, number][] = [["companies added", added], ["readable", sum("readable")], ["matches", sum("matches")],
    ["good matches", sum("good")], ["opened", sum("opened")], ["applied", sum("applied")]];
  return (
    <ol className="search-funnel" aria-label="What your searches have found">
      {steps.map(([label, value]) => <li key={label}><span className="num">{n(value)}</span> {label}</li>)}
    </ol>
  );
}

function ScoreRow({ s, open, onToggle, children }: { s: Scored; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const hits = s.last?.results ?? [];
  return (
    <>
      <tr className={s.runs && !s.new ? "is-empty" : undefined}>
        {children}
        <td>
          {hits.length > 0 && (
            <button type="button" className="text-button" aria-expanded={open} onClick={onToggle}>
              {open ? "Hide results" : "Results"}
            </button>
          )}
        </td>
      </tr>
      {open && (
        <tr className="search-results-row">
          <td colSpan={9}>
            <p className="hint">
              {s.queries ? `Used ${plural(s.queries, "web search", "web searches")} since you updated, ` : ""}
              {s.results ? `${Math.round((s.overlap / s.results) * 100)}% of its results were companies you already watch. ` : ""}
              {s.last_match ? `Its newest match came ${when(s.last_match)}. ` : "None of its companies has had a match yet. "}
              {hits.length} results on {when(s.last!.at)}{s.companies.length ? `. Companies it found lately: ${s.companies.join(", ")}` : ""}.
            </p>
            <ol className="search-results">
              {hits.map((h, i) => (
                <li key={i} className={`outcome-${h.outcome}`}>
                  <External href={h.url}>{h.title || h.url}</External>
                  <span className="search-outcome">{h.outcome === "added" && h.company ? `Added ${h.company}` : OUTCOME[h.outcome]}</span>
                </li>
              ))}
            </ol>
          </td>
        </tr>
      )}
    </>
  );
}

/** Companies Pathfinder still can't read jobs from, and why: to save as a spreadsheet, copy, or work
 *  through here by opening each one's home page and adding its careers page. */
export function MissingBoards({ card = false }: { card?: boolean }) {
  const list = useQuery({ queryKey: ["companies-missing"], queryFn: () => api<Missing[]>("companies/missing"), staleTime: 60_000 });
  const client = useQueryClient();
  const [saved, setSaved] = useState<string | null>(null);
  const rows = list.data ?? [];
  if (!rows.length) return null;
  const systems = rows.filter((m) => m.system).length;

  async function save() {
    try {
      const r = await send<{ file: string; count: number }>("companies/missing/save", "POST");
      setSaved(r.file);
      toast(`Saved ${plural(r.count, "company", "companies")} to ${r.file} in your Pathfinder folder.`, "good",
        { label: "Show the folder", run: () => { void send("folder/open", "POST"); } });
    } catch (e) {
      toast(e instanceof Error ? e.message : "That didn't save. Try again.", "bad");
    }
  }

  async function removeAll() {
    try {
      const r = await send<{ count: number; file: string }>("companies/missing/remove", "POST");
      await client.invalidateQueries({ queryKey: ["companies-missing"] });
      await client.invalidateQueries({ queryKey: ["companies"] });
      toast(r.count ? `Removed ${plural(r.count, "company", "companies")}. They're kept in ${r.file}, so any of them can be added back.`
        : "Nothing to remove: each of these has a job in your tracker.", "good");
    } catch (e) {
      toast(e instanceof Error ? e.message : "That didn't work. Try again.", "bad");
    }
  }

  async function copy() {
    const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [["Company", "Region", "Why", "Job system", "Careers page", "Home page"].join(","),
      ...rows.map((m) => [m.company, m.region, m.why, m.system, m.careers_url, m.home_page].map((v) => cell(v ?? "")).join(","))];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast(`Copied ${plural(rows.length, "company", "companies")}. Paste them anywhere, like a spreadsheet or a chat.`, "good");
    } catch {
      toast("Couldn't copy. Use Save as spreadsheet instead.", "bad");
    }
  }

  const body = (
    <>
      <p className="hint">
        Pathfinder looks some of these up each run: the open company list first, then one web search each. A company that
        gets a board or a readable careers page leaves this list. <strong>Find job boards</strong> at the top of this page looks
        them all up now. To add one yourself, open its home page, find its careers page, then open the company below and
        paste it into <strong>Careers page</strong>.{systems ? ` ${plural(systems, "careers page")} ${systems === 1 ? "uses" : "use"} a job system Pathfinder can't read yet.` : ""}
      </p>
      <div className="missing-actions">
        <button type="button" className="button small" onClick={save}>Save as spreadsheet</button>
        <button type="button" className="button small" onClick={copy}>Copy list</button>
        {saved && <span className="hint">Saved as {saved} in your Pathfinder folder.</span>}
        <Confirm label="Remove these companies" yes={`Remove ${plural(rows.length, "company", "companies")}`} onYes={removeAll}
          question={`Take these ${plural(rows.length, "company", "companies")} out of your company list? Any with a job in your tracker stay. The rest are saved to companies_removed.csv first, so you can add them back.`} />
      </div>
      <div className="table-wrap">
        <table className="data compact missing-table">
          <thead><tr><th>Company</th><th>Why</th><th>Job system</th><th>Looked up</th><th>Home page</th></tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.company}>
                <td><button type="button" className="text-button" onClick={() => go("companies", { c: m.company })}>{m.company}</button>
                  {m.region && <span className="cell-sub">{m.region}</span>}</td>
                <td>{m.why}</td>
                <td>{m.system}</td>
                <td>{m.looked_up ? day(m.looked_up) : "Not yet"}</td>
                <td>{m.home_page
                  ? <External href={m.home_page}>{m.home_page.replace(/^https:\/\//, "").replace(/\/$/, "")}</External>
                  : <External href={siteFor(m)}>Search the web</External>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
  const summary = `${plural(rows.length, "company", "companies")} with no job board Pathfinder can read`;
  if (card) {
    return (
      <section className="card finding" aria-labelledby="missing-title">
        <details className="finding-missing">
          <summary id="missing-title">{summary}</summary>
          {body}
        </details>
      </section>
    );
  }
  return <details className="finding-other finding-missing"><summary>{summary}</summary>{body}</details>;
}

/** How far through the open company list you are. */
function OtherSources({ data, inside = false }: { data: Discovery; inside?: boolean }) {
  const ex = data.explore;
  if (!ex?.enabled) return null;
  const body = (
    <p className="hint">
      {ex.total ? `${n(Math.min(ex.checked, ex.total))} of ${n(ex.total)} job boards checked, ` : "Not checked yet. "}
      {ex.total ? `${plural(ex.kept, "company", "companies")} with jobs for you added.` : `${n(ex.per_run)} boards are checked each run.`}
      {ex.last_run && ` Last checked ${when(ex.last_run)}.`}
    </p>
  );
  if (inside) return <div className="finding-other"><h3>Open company list</h3>{body}</div>;
  return (
    <section className="card finding" aria-labelledby="sources-title">
      <div className="finding-head">
        <h2 id="sources-title">Open company list</h2>
        <button className="text-button" onClick={() => go("settings", { tab: "search" })}>Change</button>
      </div>
      {body}
    </section>
  );
}
