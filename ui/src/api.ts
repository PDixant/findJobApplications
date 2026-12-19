// The window's only way to reach your data: the local server started by app.py.
// app.py opens the window at /#token=..., and every request carries that token.

const TOKEN_KEY = "jw.token";

const EVENTS_KEY = "jw.events";

function storeToken(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* storage unavailable; the token stays in memory */
  }
}

function readToken(): string {
  const match = window.location.hash.match(/token=([^&]+)/);
  if (match) {
    const token = decodeURIComponent(match[1]);
    storeToken(TOKEN_KEY, token);
    const events = window.location.hash.match(/events=([^&]+)/);
    if (events) storeToken(EVENTS_KEY, decodeURIComponent(events[1]));
    history.replaceState(null, "", window.location.pathname + "#/dashboard");
    return token;
  }
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

function readEventsToken(): string {
  try {
    return sessionStorage.getItem(EVENTS_KEY) ?? "";
  } catch {
    return "";
  }
}

export const TOKEN = readToken();
const EVENTS_TOKEN = readEventsToken();

/** You clicked a posting's link: tell the app which one, and from which screen. Never blocks the link. */
export function logOpen(key: string, place: string) {
  fetch("/api/opened", {
    method: "POST", keepalive: true,
    headers: { "X-Token": TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify({ key, place }),
  }).then(() => window.dispatchEvent(new CustomEvent("pf:opened", { detail: key }))).catch(() => { /* best effort */ });
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    ...init,
    headers: { "X-Token": TOKEN, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  if (!response.ok) {
    let message = `The app's server answered ${response.status}.`;
    try {
      const body = await response.json();
      if (body?.detail) message = String(body.detail);
    } catch {
      /* not JSON */
    }
    throw new ApiError(response.status, message);
  }
  return response.json() as Promise<T>;
}

export function eventsUrl(): string {
  return `/api/events?token=${encodeURIComponent(EVENTS_TOKEN)}`;
}

// ------------------------------------------------------------------ shapes

export type Region = { name: string; color: string | null };

export type Meta = {
  folder: string;
  statuses: string[];
  outreach: string[];
  regions: Region[];
  colors: {
    status: Record<string, [string, string]>;
    outreach: Record<string, string>;
    level: Record<string, string | null>;
    tier: Record<string, string>;
  };
  run_modes: Record<string, string>;
  settings_problem: string | null;
  code_changed?: boolean;
  can_restart?: boolean;
};

export type RunMode = "full" | "refilter" | "since" | "search" | "career_pages" | "check" | "scores";

export type Run = {
  id: string;
  mode: RunMode;
  label: string;
  source?: string; // "app" (a button here) or "schedule" (Settings, Automatic runs)
  status: "running" | "finished" | "cancelled" | "failed" | "skipped";
  phase: string;
  started: string;
  finished: string | null;
  done: number;
  total: number | null;
  last_company: string;
  failed_boards: number;
  new: string[];
  rate_limited: string[];
  waiting?: string[]; // companies slow to answer, when nothing else is coming in
  requests?: Record<string, number>;
  error: string;
  cancelled: boolean;
};

export type Summary = {
  last_run: string | null;
  last_check: string | null;
  jobs: { tracked: number; open: number; new_24h: number; matches?: number; applications?: number };
  companies: { listed: number; enabled: number; results: Record<string, number> };
  postings: { total: number; open: number };
  usage: {
    month: string;
    search: { provider: string; used: number; limit: number; key_set: boolean };
    hunter: { used: number; limit: number; key_set: boolean };
  };
  schedule: { runs_per_day: number | null };
  run: Run | null;
  busy_elsewhere: boolean;
  edits_in: "app" | "excel";
};

export type Job = {
  /** who to write to there; null until the company is looked up */
  recruiter: ({ state: "found"; by_name: boolean; looked_up: boolean } & Pick<ContactPerson, "name" | "position" | "email" | "kind" | "verification" | "executive" | "source">)
    | { state: "none" } | { state: "looking" } | null;
  key: string;
  company: string;
  title: string;
  url: string;
  locations: string[];
  region: string;
  level: string;
  stack: string[];
  title_word?: string;
  nominated?: string;
  provider: string;
  found: string | null;
  posted: string | null;
  open: boolean;
  closed: string | null;
  status: string;
  notes: string;
  outreach: string;
  score: string;
  tier: string;
  applied: string | null;
  application_recorded?: boolean;
  pay: Pay | null;
  work_auth: { id: string; label: string }[] | null;
  workplace: "remote" | "hybrid" | "on-site" | null;
  relocation: boolean | null;
  years: number | null;
  years_over: boolean;
  rank?: { score: number; reasons: [string, number][] } | null; // how well it fits, with the reasons
  same_as?: string | null; // another posting of the same job, shown in its place
  copies?: number; // how many other postings of this same job are folded into this one
  opened?: number; // times you opened the posting from Pathfinder
  last_opened?: string | null;
  reposted?: boolean;
  open_days?: number | null;
  long_open?: boolean;
  connections: number;
  fit: { verdict: Verdict; score: number; summary: string } | null;
  tailored: boolean;
};

export type Pay = { min: number; max: number; currency: string; period: "year" | "hour"; text: string };
export type Verdict = "APPLY" | "STRETCH" | "SKIP";

export type Fit = {
  verdict: Verdict; score: number; summary: string; strengths: string[]; gaps: string[];
  requirements: { text: string; status: "MET" | "PARTIAL" | "MISSING" }[]; at: string; model: string;
};

export type Tailored = {
  tex: string; pdf: string | null; compiler: string | null; problem: string | null;
  overleaf?: string | null; needs_xelatex?: boolean;
  provider?: string; model?: string; pages?: number | null; base_pages?: number | null;
  verdict: Verdict | null; numbers_to_find: string[]; notes: string; at: string;
};

export type Connection = { first: string; last: string; url: string; position: string; connected: string };

export type JobDetailsData = { key: string; fit: Fit | null; tailored: Tailored | null; people: Connection[] };

export type AiStatus = {
  key_set: boolean; provider?: string; used: number; limit: number; model: string; score_new_matches: boolean;
  resume_tex: string; resume_tex_found: boolean; latex: string | null; rules_found: boolean;
  unscored: number; scoring: boolean; consented: string | null; automatic_consent: string | null;
};

export type FollowUp = { key: string; company: string; title: string; kind: "application" | "email"; days: number };

export type Pipeline = {
  by_status: Record<string, number>; applied_total: number; applied_weeks: { week: string; applied: number }[];
  undated_applications: number;
  heard_back: number; response_rate: number | null; fit: Record<Verdict, number>;
  follow_ups: FollowUp[]; follow_up_after_days: number;
};

export type Company = {
  priority: string;
  region: string;
  company: string;
  score: string;
  tier: string;
  type: string;
  ticker: string;
  stage: string;
  board: string;
  slug: string;
  careers_url: string;
  home_page: string;
  system: string;
  domain: string;
  ats: string;
  hubs: string;
  status: string;
  verified: string;
  market_cap_b: string;
  stock_12m_pct: string;
  revenue_growth_pct: string;
  profit_margin_pct: string;
  last_raise: string;
  layoffs_12m: string;
  metrics_updated: string;
  notes: string;
  enabled: boolean;
  pending: boolean;
  from_config: boolean;
  result: string;
  why: string;
  checked: string | null;
  last_ok: string | null;
  partial: boolean;
  found_on: string;
  found_slug: string;
  open: number | null;
  matches: number;
};

export type Posting = {
  key: string;
  company: string;
  provider: string;
  title: string;
  locations: string[];
  url: string;
  posted: string | null;
  first_seen: string | null;
  open: boolean;
  closed: string | null;
  tracked: boolean;
};

export type PostingPage = { total: number; page: number; size: number; rows: Posting[] };

// What each company result means, in plain words, with its colour in the companies chart.
export const RESULTS: Record<string, { label: string; tone: string; explain: string }> = {
  OK: { label: "Read", tone: "ok", explain: "Its job board was read this run." },
  PARTIAL: {
    label: "Read in part",
    tone: "ok",
    explain: "Read this run, but some jobs could have been missed: its list isn't in date order, or job pages were left for the next runs.",
  },
  RETRY: {
    label: "Paused",
    tone: "paused",
    explain: "A site asked for a pause (rate limit) or the run was cancelled. Read again next run.",
  },
  "NO JOBS READ": {
    label: "Nothing readable",
    tone: "unreadable",
    explain: "Its careers page loaded but listed no jobs the app could read.",
  },
  "NOT FOUND": { label: "No board found", tone: "missing", explain: "No job board or careers page found yet." },
  ERROR: { label: "Error", tone: "error", explain: "Reading its board failed this run." },
  PENDING: { label: "Waiting", tone: "paused", explain: "Board detection is spread over several runs." },
  MANUAL: { label: "Check by hand", tone: "manual", explain: "Uses its own careers site; check it directly." },
  OFF: { label: "Turned off", tone: "off", explain: "Turned off in your company list." },
  "": { label: "Not checked yet", tone: "off", explain: "Not read yet. It will be on the next run." },
};

// Chart order too: neighbours in this order stay apart for colour-blind readers (checked).
export const RESULT_ORDER = ["OK", "PARTIAL", "RETRY", "NO JOBS READ", "MANUAL", "NOT FOUND", "ERROR", "PENDING", "OFF", ""];

/** A read that may have missed jobs shows as its own result on the Companies screen. */
export const shownResult = (c: { result: string; partial?: boolean }) => (c.result === "OK" && c.partial ? "PARTIAL" : c.result);

export function resultInfo(result: string) {
  return RESULTS[result] ?? { label: result, tone: "off", explain: "" };
}

// ------------------------------------------------------------------ editing

export type JobEdit = Partial<Pick<Job, "status" | "notes" | "outreach">>;
export type JobUndo = {
  group: "status" | "outreach";
  before: Record<string, string | number | boolean | null>;
  after: Record<string, string | number | boolean | null>;
};

export type FieldKind = string; // list, number, bool, text, regions, choice:a,b, choices:a,b
export type RegionValue = { name: string; color: string; match: string[] };
export type SettingField = { key: string; kind: FieldKind; help: string; value: unknown };
export type SettingsSection = { id: string; title: string; fields: SettingField[] };
export type PlainCheck = {
  id: string; label: string; words?: string[]; text?: string; note?: string;
  groups?: { name: string; words: string[] }[]; except?: string[];
};
export type PlainSummary = {
  checks: PlainCheck[];
  search: { on: boolean; provider: string; key: boolean; key_name: string; per_day: string; searches: number; queries: number;
            monthly_limit: number; look_back: string; watch_new: boolean };
  extras: { id: string; label: string; on: boolean; text: string }[];
  files: { tracker: string; companies: string };
};
export type SettingsData = { sections: SettingsSection[]; explain: string; summary: PlainSummary };
export type Changes = Record<string, Record<string, unknown>>;

export type KeyStatus = { name: string; label: string; set: boolean; source: string | null; preview: string };
export type KeysData = {
  store: boolean;
  store_name: string | null;
  search_provider: string;
  ai_provider?: "anthropic" | "gemini" | "openai" | "ollama";
  keys: KeyStatus[];
};

export type ImportPreview = {
  id: string;
  filename: string;
  rows: number;
  added: Pick<Company, "company" | "region" | "board" | "slug" | "careers_url" | "notes">[];
  updated: Pick<Company, "company" | "region" | "board" | "slug" | "careers_url" | "notes">[];
};

export const send = <T,>(path: string, method: string, body?: unknown) =>
  api<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export async function upload<T>(path: string, file: File): Promise<T> {
  return api<T>(path, { method: "POST", body: file, headers: { "Content-Type": "application/octet-stream" } });
}

// ------------------------------------------------------------------ Phases 3 and 4

export type Person = {
  name: string; position: string; email: string; kind: string; executive: boolean;
  confidence: number; verification: string; linkedin: string;
};

export type Draft = {
  id: number; company: string; job_keys: string[]; to_email: string; to_name: string; position: string; kind: string;
  subject: string; body: string; linkedin_note: string; attach: string; follow_up: number;
  status: "draft" | "opened" | "sent" | "replied"; created: string; updated: string; sent: string | null;
};

export type HunterCredits = { key_set: boolean; left: number; limit: number; today: number; auto: boolean };

export type ContactPerson = Person & { source: "posting" | "hunter" | "you" };
export type Guesses = { domain: string | null; addresses: { email: string; known: boolean }[] };

/** What the Today page shows of a match. */
export type TodayJob = Pick<Job, "key" | "company" | "title" | "open" | "region" | "level" | "found" | "posted" | "status" | "fit">;

export type JobRecruiter = {
  company: string;
  looking: boolean;
  /** everyone known there, best first; contacts is what Hunter said, null until it is asked */
  people: ContactPerson[];
  domain: string | null;
  contacts: { domain: string | null; by_name: boolean; fetched: string; error: string | null } | null;
  linkedin: string[];
  drafts: Draft[];
  written: Pick<Draft, "to_email" | "to_name" | "sent" | "status">[];
  hunter: { used: number; limit: number; key_set: boolean; auto: boolean };
  writer: boolean;
  gmail: boolean;
};

export type OutreachCompany = {
  company: string;
  stage: "follow_up" | "to_write" | "drafts" | "sent" | "replied";
  domain: string | null;
  contacts: { people: Person[]; suggested: string[]; domain: string | null; pattern: string | null;
              fetched: string; error: string | null } | null;
  linkedin: string[];
  jobs: { key: string; title: string; url: string; status: string; outreach: string; posted: string | null;
          region: string; outreach_sent: string | null; applied: string | null }[];
  drafts: Draft[];
  follow_up_due: string[];
  /** Skipped roles at this company that belong in the queue. Hidden unless include_skipped. */
  skipped?: number;
};

export type OutreachData = {
  companies: OutreachCompany[];
  /** Skipped roles withheld from the queue, including companies that disappear until shown. */
  skipped?: number;
  hunter: { used: number; limit: number; key_set: boolean };
  writer: { key_set: boolean; model: string };
  gmail: boolean;
  follow_up_after_days: number;
  packets: { folder: string; has_emails: boolean; name: string }[];
};

export type RunRecord = {
  id: number; started: string; finished: string | null; label: string; source: string;
  status: "running" | "finished" | "cancelled" | "failed";
  summary: {
    minutes?: number; boards_read?: number; boards_paused?: number; requests?: number;
    by_site?: Record<string, number>; new_postings?: number; new_matches?: string[]; open_matches?: number;
    offline?: boolean; companies?: string[] | null; error?: string;
  };
};

export type ScheduleStatus = {
  enabled: boolean; times: string[]; paused: boolean; next: string | null; running_in_app: boolean;
  startup_supported: boolean; startup: boolean; tray: boolean; keep_in_tray: boolean;
};

export type UpdateChange = { sha: string; date: string | null; message: string };
export type UpdateInfo = {
  current: string; kind: "git" | "download" | "installed" | "portable"; commit: string | null; date: string | null;
  latest: string | null; url: string | null; newer: boolean; behind: number | null; changes: UpdateChange[];
  can_update: boolean; problem: string | null; installed: boolean; checked: string;
  news?: Release[]; version?: string | null; // what's new in plain words, and the version it's for
};
export type Release = { version: string; date: string | null; title: string; items: { kind: string; lead: string; text: string }[] };
export type UpdateResult = { from: string | null; to: string; files: number; packages: boolean; restart: boolean };
