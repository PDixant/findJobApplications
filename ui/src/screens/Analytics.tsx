import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { ErrorNote, useTip } from "../components/bits";
import { TableSkeleton } from "../components/Table";
import { day, n, when } from "../format";
import { go } from "../router";

type Bar = { label: string; value: number; good?: number };
type Run = { at: string; label: string; minutes: number; new_postings: number; new_matches: number; boards_read: number;
  paused: number; requests: number; companies_added: number };
type Data = {
  days: string[];
  totals: { open_matches: number; good: number; opened: number; applied: number; watched: number };
  matches_by_day: { day: string; value: number; good: number }[];
  opened_by_day: { day: string; value: number }[];
  postings_by_day: { day: string; value: number }[];
  quality: Bar[]; regions: Bar[]; levels: Bar[]; companies: Bar[]; sources: Bar[]; funnel: Bar[]; results: Bar[];
  runs: Run[];
};

const SPANS = [14, 30, 90] as const;

/** Analytics: what your matches look like, what you did with them, and how runs and job boards are doing. */
export function Analytics() {
  const [span, setSpan] = useState<number>(30);
  const q = useQuery({ queryKey: ["analytics", span], queryFn: () => api<Data>(`analytics?days=${span}`), staleTime: 60_000 });
  const d = q.data;
  return (
    <>
      <header className="page-head">
        <h1>Analytics</h1>
        <div className="segmented" role="group" aria-label="Days shown">
          {SPANS.map((s) => <button key={s} aria-pressed={span === s} onClick={() => setSpan(s)}>{s} days</button>)}
        </div>
      </header>
      <hr className="character" style={{ marginBottom: 32 }} />
      <ErrorNote error={q.error} />
      {!d ? <TableSkeleton /> : (
        <>
          <dl className="an-tiles">
            <Tile label="Open matches" value={d.totals.open_matches} />
            <Tile label="Good or Strong" value={d.totals.good} />
            <Tile label={`Opened, last ${span} days`} value={d.totals.opened} />
            <Tile label="Applied" value={d.totals.applied} />
          </dl>

          <h2 className="an-section">Your matches</h2>
          <div className="an-grid">
            <Card title={`New matches a day, last ${span} days`} wide>
              <Columns items={d.matches_by_day.map((x) => ({ key: x.day, value: x.value,
                tip: <><strong>{n(x.value)} new {x.value === 1 ? "match" : "matches"}</strong>{day(x.day)}: {n(x.good)} Good or Strong</> }))}
                first={day(d.days[0])} last="Today" label="New matches a day" />
            </Card>
            <Card title="Open matches by Match score"><HBars items={d.quality} /></Card>
            <Card title="Open matches by place"><HBars items={d.regions} withGood /></Card>
            <Card title="Open matches by level"><HBars items={d.levels} /></Card>
            <Card title="Where open matches come from" note="Which list each match's company came from.">
              <HBars items={d.sources} withGood />
            </Card>
            <Card title="Companies with the most Good or Strong matches" wide><HBars items={d.companies} withGood /></Card>
          </div>

          <h2 className="an-section">What you did</h2>
          <div className="an-grid">
            <Card title="From match to offer" note="Opened counts only postings opened from Pathfinder, logged since Dec 9. Applied and later come from the status you set, so marking jobs keeps this right.">
              <HBars items={d.funnel} />
            </Card>
            <Card title={`Postings you opened a day, last ${span} days`}>
              <Columns items={d.opened_by_day.map((x) => ({ key: x.day, value: x.value,
                tip: <><strong>{n(x.value)} opened</strong>{day(x.day)}</> }))} first={day(d.days[0])} last="Today" label="Postings opened a day" />
            </Card>
          </div>

          <h2 className="an-section">Runs and job boards</h2>
          <div className="an-grid">
            <Card title={`Postings first seen a day, last ${span} days`} note="Every posting on every board, matched or not.">
              <Columns items={d.postings_by_day.map((x) => ({ key: x.day, value: x.value,
                tip: <><strong>{n(x.value)} postings</strong>{day(x.day)}</> }))} first={day(d.days[0])} last="Today" label="Postings first seen a day" />
            </Card>
            <Card title="Companies by what happened on the last run" note={`${n(d.totals.watched)} companies watched.`}>
              <HBars items={d.results} />
            </Card>
            <RunCharts runs={d.runs} />
          </div>
          <p className="hint an-foot">How each web search is doing, from companies added to jobs applied for, is under{" "}
            <button className="text-button" onClick={() => go("companies")}>Companies, Finding new companies</button>.</p>
        </>
      )}
    </>
  );
}

function Tile({ label, value }: { label: string; value: number }) {
  return <div className="an-tile"><dt>{label}</dt><dd className="num">{n(value)}</dd></div>;
}

function Card({ title, note, wide, children }: { title: string; note?: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className={`card an-card ${wide ? "wide" : ""}`}>
      <h3>{title}</h3>
      {note && <p className="hint">{note}</p>}
      {children}
    </section>
  );
}

/** Horizontal bars, longest first, each with its number (and how many are Good or Strong). */
function HBars({ items, withGood = false }: { items: Bar[]; withGood?: boolean }) {
  const tip = useTip();
  const max = Math.max(1, ...items.map((b) => b.value));
  if (!items.some((b) => b.value)) return <p className="hint">Nothing yet.</p>;
  return (
    <>
      <ul className="hbars" onMouseLeave={tip.hide}>
        {items.map((b) => (
          <li key={b.label} onMouseMove={(e) => tip.show(e, <><strong>{b.label}</strong>{n(b.value)}{withGood && b.good !== undefined ? `, ${n(b.good)} Good or Strong` : ""}</>)}>
            <span className="hbar-label" title={b.label}>{b.label}</span>
            <span className="hbar-track"><span className="hbar-fill" style={{ width: `${(b.value / max) * 100}%` }} /></span>
            <span className="hbar-value num">{n(b.value)}{withGood && b.good !== undefined && <span className="quiet">, {n(b.good)} good</span>}</span>
          </li>
        ))}
      </ul>
      {tip.node}
    </>
  );
}

/** Columns over time, one per day or per run, with a hover note and a table for screen readers. */
function Columns({ items, first, last, label }: { items: { key: string; value: number; tip: ReactNode }[]; first: string; last: string; label: string }) {
  const tip = useTip();
  const max = Math.max(1, ...items.map((x) => x.value));
  return (
    <figure className="weeks an-columns">
      <figcaption className="sr-only">{label}</figcaption>
      <span className="an-max num" aria-hidden="true">{n(max)}</span>
      <div className="week-bars days" onMouseLeave={tip.hide} style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}>
        {items.map((x) => (
          <div key={x.key} className="week" onMouseMove={(e) => tip.show(e, x.tip)}>
            {x.value > 0 && <div className="week-bar" style={{ height: `${(x.value / max) * 100}%` }} />}
          </div>
        ))}
      </div>
      <div className="week-axis" aria-hidden="true"><span>{first}</span><span>{last}</span></div>
      <table className="sr-only"><caption>{label}</caption>
        <tbody>{items.map((x) => <tr key={x.key}><th>{x.key}</th><td>{x.value}</td></tr>)}</tbody></table>
      {tip.node}
    </figure>
  );
}

/** The last runs: what each found, how long it took, and how often job sites asked it to slow down. */
function RunCharts({ runs }: { runs: Run[] }) {
  if (!runs.length) return null;
  const first = day(runs[0].at), last = "Latest";
  const detail = (r: Run) => `${when(r.at)}: ${n(r.boards_read)} boards, ${n(r.requests)} requests, ${r.minutes} min`;
  const chart = (title: string, note: string | undefined, pick: (r: Run) => number, unit: string) => (
    <Card title={title} note={note}>
      <Columns items={runs.map((r) => ({ key: r.at, value: pick(r), tip: <><strong>{n(pick(r))} {unit}</strong>{detail(r)}</> }))}
        first={first} last={last} label={title} />
    </Card>
  );
  return (
    <>
      {chart("New matches each run", `Your last ${runs.length} runs.`, (r) => r.new_matches, "new matches")}
      {chart("New postings each run", undefined, (r) => r.new_postings, "new postings")}
      {chart("Minutes each run", undefined, (r) => Math.round(r.minutes), "minutes")}
      {chart("Boards paused each run", "Job sites that asked Pathfinder to slow down. They're read on the next run.", (r) => r.paused, "boards paused")}
    </>
  );
}
