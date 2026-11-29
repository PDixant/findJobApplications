import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { useTip } from "../components/bits";
import { n, when } from "../format";
import { go } from "../router";

// Finding companies: how many new companies web search turned up each day, and what every search
// found on its last run. A drop shows at once, and a search that finds nothing can be removed with
// evidence (Settings, Finding companies, Remove).

type Day = { day: string; added: number; boards: number; queries: number; runs: number };
type Search = { query: string; mine: boolean; queries: number; boards: number; added: number };
type Discovery = {
  days: Day[];
  last: { at: string; provider: string; queries: number; boards: number; added: number; failed: string; searches: Search[] } | null;
  last_skip: { at: string; reason: "no_key" | "limit" | "no_searches" } | null;
  enabled: boolean; used: number; limit: number;
  explore?: { enabled: boolean; per_run: number; checked: number; total: number; kept: number; last_run: string | null };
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
  if (!d.data.enabled) return <OtherSources data={d.data} />;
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
      {last && last.searches?.length > 0 && (
        <details className="finding-last">
          <summary>What each search found on {when(last.at)}</summary>
          {last.failed && <p className="hint">Stopped early: {last.failed}</p>}
          <div className="table-wrap">
          <table className="data compact">
            <thead><tr><th>Search</th><th className="num-col">Queries used</th><th className="num-col">Job boards</th><th className="num-col">New companies</th></tr></thead>
            <tbody>
              {last.searches.map((s, i) => {
                const q = shortQuery(s.query);
                return (
                  <tr key={i} className={s.queries && !s.boards ? "is-empty" : undefined}>
                    <td title={s.query}><span className="finding-sites">{s.mine ? "Yours" : q.sites}</span> {q.rest}</td>
                    <td className="num-col">{n(s.queries)}</td>
                    <td className="num-col">{n(s.boards)}</td>
                    <td className="num-col">{n(s.added)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          <p className="hint">A search that keeps finding no job boards is worth removing or rewording in Settings, Finding companies.</p>
        </details>
      )}
      <OtherSources data={d.data} inside />
    </section>
  );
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
