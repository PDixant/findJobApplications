import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, send } from "../api";
import { Empty, ErrorNote, External } from "../components/bits";
import { TableSkeleton } from "../components/Table";
import { ago, n, plural } from "../format";
import { toast } from "../live";
import { go } from "../router";

// Nominations: jobs with one of your titles that just missed being a match. Each one missed exactly
// one soft check: a remote or unlisted place, none of your skills named, or a little more experience
// than you set. Worth a look; one click adds it to your matches, or puts it away for good.

export type Nomination = {
  key: string; company: string; title: string; locations: string[]; url: string; posted: string | null;
  appeared: string; kind: "places" | "skills" | "years"; why: string; stack: string[]; region: string; described: boolean;
};

const KINDS: { id: Nomination["kind"]; label: string; explain: string }[] = [
  { id: "places", label: "Place", explain: "Remote, or no place given, so it isn't in one of your regions. Often open to you anyway: check where they hire." },
  { id: "skills", label: "Skills", explain: "The description names none of your skills. Sometimes the listing is just thin." },
  { id: "years", label: "Experience", explain: "Asks for up to two more years than you set. Many teams treat years as a guide, not a rule." },
];

export const useNominations = () =>
  useQuery({ queryKey: ["nominations"], queryFn: () => api<Nomination[]>("nominations"), staleTime: 60_000 });

export function Nominations() {
  const list = useNominations();
  const client = useQueryClient();
  const [kind, setKind] = useState<Nomination["kind"] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of list.data ?? []) m.set(x.kind, (m.get(x.kind) ?? 0) + 1);
    return m;
  }, [list.data]);
  const shown = (list.data ?? []).filter((x) => !kind || x.kind === kind);

  async function act(x: Nomination, what: "add" | "skip") {
    setBusy(x.key);
    try {
      await send(`nominations/${what}?key=${encodeURIComponent(x.key)}`, "POST");
      client.setQueryData<Nomination[]>(["nominations"], (old) => (old ?? []).filter((y) => y.key !== x.key));
      if (what === "add") {
        client.invalidateQueries({ queryKey: ["jobs"] });
        client.invalidateQueries({ queryKey: ["summary"] });
        toast(`${x.title} at ${x.company} is in your matches.`, "good");
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "That didn't save. Try again.", "bad");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <p className="lede nominations-lede">
        Jobs from the last week with one of your titles that just missed being a match, on one check only.
        Add the ones worth a look to your matches; Not for me hides a job for good.
      </p>
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Why it was held back">
          <button aria-pressed={kind === null} onClick={() => setKind(null)}>All <span className="num">{n(list.data?.length ?? 0)}</span></button>
          {KINDS.filter((k) => counts.get(k.id)).map((k) => (
            <button key={k.id} aria-pressed={kind === k.id} onClick={() => setKind(k.id)} title={k.explain}>
              {k.label} <span className="num">{n(counts.get(k.id) ?? 0)}</span>
            </button>
          ))}
        </div>
      </div>
      {kind && <p className="hint" style={{ marginBottom: 16 }}>{KINDS.find((k) => k.id === kind)?.explain}</p>}
      <ErrorNote error={list.error} />
      {!list.data ? <TableSkeleton /> : !shown.length ? (
        <Empty small title="No nominations right now">
          When a job with one of your titles misses by a single check, it shows here. Your filters are in{" "}
          <button className="text-button" onClick={() => go("settings", { tab: "jobs" })}>Settings, Which jobs</button>.
        </Empty>
      ) : (
        <div className="table-wrap">
          <table className="data nominations">
            <thead>
              <tr>
                <th className="col-found">Found</th><th>Job</th><th>Why it was held back</th><th className="col-act"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((x) => (
                <tr key={x.key}>
                  <td className="col-found">{ago(x.appeared)}</td>
                  <td>
                    <External href={x.url} log={{ key: x.key, place: "nominations" }}><strong>{x.title}</strong></External>
                    <span className="sub">{x.company}{x.locations.length ? `, ${x.locations.slice(0, 2).join("; ")}` : ""}</span>
                  </td>
                  <td>
                    {x.why}.
                    {x.stack.length > 0 && <span className="sub">Mentions {x.stack.slice(0, 4).join(", ")}</span>}
                    {!x.described && x.kind === "places" && <span className="sub">Description not read yet</span>}
                  </td>
                  <td className="col-act">
                    <div className="row-actions">
                      <button className="button" disabled={busy === x.key} onClick={() => act(x, "add")}>Add to my matches</button>
                      <button className="text-button" disabled={busy === x.key} onClick={() => act(x, "skip")}>Not for me</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {shown.length > 0 && <p className="hint" style={{ marginTop: 16 }}>{plural(shown.length, "nomination")} shown, newest first.</p>}
    </>
  );
}
