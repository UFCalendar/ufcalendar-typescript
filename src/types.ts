/**
 * Hand-written shapes for the payloads people actually consume. Field names
 * come from the serializers in `apps/api/src/routes/*.ts`, not from
 * imagination — if a field is not here it is because the API does not send
 * it. The generated `paths` type (from the OpenAPI document) is exported
 * alongside these for anything not covered.
 *
 * Everything is snake_case because the wire is.
 */

/** `{"data": ..., "meta": ...}` — every JSON response. */
export interface Envelope<T> {
  data: T;
  meta?: Meta;
}

export interface Meta {
  pagination?: { next_cursor: string | null; has_more: boolean };
  [k: string]: unknown;
}

export interface RateLimit {
  /** Monthly quota. */
  limit: string | null;
  remaining: string | null;
  reset: string | null;
}

/* ── orgs ────────────────────────────────────────────────────────────── */

export interface Org {
  slug: string;
  name: string;
  short_name: string | null;
  sport: string;
  country: string | null;
  /** ISO-3166 alpha-2 (2026-09-24). */
  country_code: string | null;
  website: string | null;
  capabilities: {
    stats: boolean;
    rounds: boolean;
    rankings: boolean;
    broadcasts: boolean;
    predictions: boolean;
    scorecards: boolean;
    /** UFCalendar consensus odds (`fightOdds()`), 2026-09-25. */
    odds: boolean;
  };
}

/* ── events ──────────────────────────────────────────────────────────── */

export type EventStatus = 'announced' | 'scheduled' | 'live' | 'completed' | 'cancelled';

/** A row of `GET /v1/events`. The card lives on the detail route. */
export interface EventSummary {
  id: number;
  slug: string;
  title: string;
  short_title: string | null;
  numbering: string | null;
  org: string;
  sport: string;
  /** UTC ISO-8601. */
  starts_at: string | null;
  main_card_at: string | null;
  prelims_at: string | null;
  early_prelims_at: string | null;
  /** Venue IANA timezone, snapshotted at write time. */
  tz: string | null;
  status: EventStatus | string;
  is_ppv: boolean;
  is_title_card: boolean;
  /** Present with `include: ['headline']`: the card's main event, or null when it has none. */
  headline?: EventHeadline | null;
}

/** Extra blocks `events({ include })` accepts. */
export type EventListInclude = 'headline';
/** Extra blocks `event(id, { include })` accepts. */
export type EventInclude = 'eta' | 'odds';
/** Extra blocks `fight(id, { include })` accepts. */
export type FightInclude = 'odds';

export interface HeadlineCorner {
  id: number;
  slug: string | null;
  name: string | null;
}

/** The main event of a card (`include: ['headline']`). A replaced main event is skipped for the active one. */
export interface EventHeadline {
  fight_id: number;
  fighter_a: HeadlineCorner | null;
  fighter_b: HeadlineCorner | null;
  weight_class: string | null;
  is_title: boolean;
  winner_fighter_id: number | null;
  method: string | null;
  round: number | null;
  time: string | null;
}

export interface Venue {
  id: number;
  slug: string | null;
  name: string;
  city: string | null;
  region: string | null;
  country: string | null;
  tz: string | null;
  capacity: number | null;
}

export interface Broadcast {
  region: string | null;
  provider: string | null;
  kind: string | null;
  url: string | null;
}

export interface EventDetail extends EventSummary {
  venue: Venue | null;
  card: Fight[];
  broadcasts: Broadcast[];
}

export interface EventChange {
  id: number;
  kind: string;
  before: unknown;
  after: unknown;
  observed_at: string | null;
}

/** The kinds `GET /v1/changes` serves (and filters by). */
export type ChangeKind =
  | 'fight-added'
  | 'fight-cancelled'
  | 'fight-reinstated'
  | 'opponent-changed'
  | 'time-changed'
  | 'venue-changed'
  | 'fighter-merged';

/** The event a feed row or a search row belongs to. */
export interface EventRef {
  id: number;
  slug: string;
  title: string;
  org: string;
  starts_at: string | null;
}

/** One row of `GET /v1/changes`: a card change plus its event. */
export interface ChangeFeedEntry extends EventChange {
  event: EventRef;
}

/** One row of `GET /v1/fights/search`: a bout plus its event. */
export interface FightSearchRow extends Fight {
  event: EventRef;
}

/** `method=` on `findFights`. */
export type FightSearchMethod = 'ko' | 'sub' | 'dec' | 'finish' | 'any';

/* ── live fight night ─────────────────────────────────────────────────────── */

export interface LiveStatLine {
  knockdowns: number | null;
  sig_strikes_landed: number | null;
  sig_strikes_attempted: number | null;
  total_strikes_landed: number | null;
  total_strikes_attempted: number | null;
  takedowns_landed: number | null;
  takedowns_attempted: number | null;
  submission_attempts: number | null;
  reversals: number | null;
  control_time_sec: number;
  [k: string]: number | null;
}

export interface LiveCorner {
  src_id: number | null;
  fighter_id: number | null;
  name: string;
  short: string;
}

export interface LiveCardRow {
  fight_id: number | null;
  src_id: number | null;
  order: number | null;
  section: 'main' | 'prelims' | 'early_prelims';
  status: 'upcoming' | 'live' | 'final' | 'cancelled';
  weight_class: string | null;
  possible_rounds: number | null;
  referee: string | null;
  a: LiveCorner | null;
  b: LiveCorner | null;
  result: { winner: 'a' | 'b' | null; method: string | null; round: number | null; time: string | null; nc: boolean } | null;
}

export interface LiveTimelineEntry {
  t: string;
  type: string;
  round: number | null;
  clock: string | null;
  side: 'a' | 'b' | null;
}

export interface LiveCurrent {
  src_id: number | null;
  fight_id: number | null;
  phase: 'prefight' | 'round' | 'break' | 'over';
  round: number | null;
  possible_rounds: number | null;
  round_length_sec: number;
  round_started_at: string | null;
  clock_sec: number | null;
  clock_observed_at: number;
  official: boolean;
  stats: { a: LiveStatLine | null; b: LiveStatLine | null } | null;
  rounds: { n: number; a: LiveStatLine | null; b: LiveStatLine | null }[];
  timeline: LiveTimelineEntry[];
}

/** The live fight-night document pushed over wss://live.ufcalendar.com/v1 and
 * returned by GET /v1/events/{id}/live (Pro and Business plans). In-fight
 * numbers are unofficial; the settled result and totals land on
 * `/v1/fights/{id}` and `/v1/fights/{id}/stats`. */
export interface LiveState {
  v: 1;
  seq: number;
  ts: number;
  hash: string;
  event: { id: number | null; slug: string | null; fmid: number | null; name: string | null; org: string; status: 'upcoming' | 'live' | 'completed'; source: string };
  card: LiveCardRow[];
  current: LiveCurrent | null;
  last: { src_id: number | null; fight_id: number | null; winner: 'a' | 'b' | null; method: string | null; round: number | null; time: string | null } | null;
}

/** One frame off the live WebSocket (`wss://live.ufcalendar.com/v1`).
 *
 * `snapshot` arrives on subscribe (`data` is null with `reason: "not_live"`
 * when nothing is streaming yet), `update` on every change, `fight.final`
 * when a bout is official and `event.completed` when the card is over. */
export interface LiveFrame {
  type: 'snapshot' | 'update' | 'fight.final' | 'event.completed' | 'pong' | 'error';
  data?: LiveState | null;
  /** On a `snapshot` with no document: why (`not_live`). */
  reason?: string;
  /** On `error`. */
  code?: string;
  message?: string;
  /** On `pong`. */
  ts?: number;
}

/* ── fights ──────────────────────────────────────────────────────────── */

/** Identity fields only — the full record is on `/v1/fighters/{id}`. */
export interface FighterRef {
  id: number;
  slug: string;
  name: string;
  nickname: string | null;
  nationality: string | null;
  /** ISO-3166 alpha-2 derived from `nationality` (2026-09-24). */
  country_code: string | null;
}

/** Normalized method vocabulary; `method` keeps the source's spelling. */
export type MethodNormalized =
  | 'ko_tko' | 'submission' | 'technical_submission' | 'decision_unanimous' | 'decision_split'
  | 'decision_majority' | 'decision' | 'draw' | 'no_contest' | 'dq' | 'other';

export interface FightResult {
  winner_fighter_id: number | null;
  method: string | null;
  method_normalized: MethodNormalized | null;
  /** One spelling per technique on a finish ("Rear-Naked Choke", "Head Kick",
   * "Doctor Stoppage"); the decision type on a decision ("Unanimous"). */
  finish_detail: string | null;
  /** Where a finish happened when recorded ("bottom guard", "mount", "distance"). */
  finish_position: string | null;
  /** Where the strikes that ended a knockout landed, when the record names
   * it; null on submissions, decisions and stoppages with no strike target. */
  finish_target: 'head' | 'body' | 'leg' | null;
  round: number | null;
  /** "m:ss" as the source printed it. */
  time: string | null;
  time_seconds: number | null;
  details: string | null;
}

export interface Fight {
  id: number;
  ordering: number | null;
  card_section: string | null;
  sport: string;
  weight_class: string | null;
  /** Slug twin in the rankings vocabulary (`womens-strawweight`, `catchweight`). */
  division_slug: string | null;
  is_title: boolean;
  is_main: boolean;
  scheduled_rounds: number | null;
  status: string | null;
  fighter_a: FighterRef | null;
  fighter_b: FighterRef | null;
  result: FightResult | null;
  referee: string | null;
  bonus: string | null;
  /**
   * Present with `event(id, { include: ['eta'] })`: estimated start (UTC ISO),
   * null for a cancelled bout. An estimate, re-anchored on each completed bout.
   */
  eta?: string | null;
  /**
   * Present with `include: ['odds']` (on `event()` and `fight()`): the latest
   * UFCalendar consensus line, or null when the bout is unpriced.
   */
  odds?: OddsPair | null;
}

/* ── consensus odds (information only, not betting advice) ───────────── */

/** One corner's side of a consensus point. */
export interface OddsLine {
  /** American moneyline (`-152`, `131`). */
  american: number;
  /** Decimal odds, 3 places. */
  decimal: number;
  /** Raw implied probability (market margin included), 4 places. */
  implied_probability: number;
}

/**
 * One UFCalendar consensus point: the mean across the sportsbooks we track
 * (book identities are never exposed). Oriented to the bout's
 * `fighter_a` / `fighter_b`.
 */
export interface OddsPair {
  a: OddsLine;
  b: OddsLine;
  /** The corner the market prices as more likely; null on an even pair. */
  favourite: 'a' | 'b' | null;
  /** Probability of corner a with the margin removed, 4 places. */
  fair_probability_a: number;
  /** How many sportsbooks backed this point. */
  sources: number;
  recorded_at: string;
}

export interface OddsMovement {
  /** Implied-probability points on corner a, opening → consensus (2 places). */
  delta_points_a: number;
  /** The corner the market moved toward; null when it did not move. */
  direction: 'a' | 'b' | null;
  since: string;
}

/** The odds block every bout carries on the odds routes. */
export interface OddsBlock {
  /** Latest point; null when the bout was never priced. */
  consensus: OddsPair | null;
  /** First point we recorded. */
  opening: OddsPair | null;
  /** Settled bouts only: the last point at or before the event start. */
  closing: OddsPair | null;
  movement: OddsMovement | null;
  /** Stored points (0 = never priced). */
  points: number;
  /** When the line last moved. */
  updated_at: string | null;
}

/** One prop market's consensus price. */
export interface PropLine {
  yes: OddsLine;
  /** Null when fewer than two sportsbooks quote the "no" side. */
  no: OddsLine | null;
  /** "Yes" with the margin removed (method of victory: its share of all six outcomes), 4 places; null when unavailable. */
  fair_probability: number | null;
  /** How many sportsbooks backed this price. */
  sources: number;
  recorded_at: string;
}

/** Over/under on one rounds line. */
export interface PropTotalRounds {
  line: number;
  over: OddsLine;
  under: OddsLine | null;
  fair_probability_over: number | null;
  sources: number;
  recorded_at: string;
}

/** Method of victory for one corner. */
export interface PropMethodCorner {
  ko: PropLine | null;
  sub: PropLine | null;
  dec: PropLine | null;
}

/** Prop-market consensus for one bout (information only, not betting advice). */
export interface FightProps {
  method: { a: PropMethodCorner; b: PropMethodCorner };
  /** Ascending by line; the one with the most `sources` is the main line. */
  total_rounds: PropTotalRounds[];
  /** Goes the distance (yes) or ends inside it (no). */
  distance: PropLine | null;
  /** True once settled: every price is the last before the event start. */
  closing: boolean;
  updated_at: string | null;
}

/** `GET /v1/fights/{id}/odds`. */
export interface FightOdds extends OddsBlock {
  fight_id: number;
  status: string | null;
  event: EventRef;
  fighter_a: { id: number; slug: string; name: string } | null;
  fighter_b: { id: number; slug: string; name: string } | null;
  /** Prop markets; null when no sportsbooks price them. */
  props: FightProps | null;
}

/** One bout of `GET /v1/events/{id}/odds`. */
export interface EventOddsRow extends OddsBlock {
  fight_id: number;
  status: string | null;
  fighter_a: { id: number; slug: string; name: string } | null;
  fighter_b: { id: number; slug: string; name: string } | null;
  /** Prop markets; null when no sportsbooks price them. */
  props: FightProps | null;
}

/** `GET /v1/events/{id}/odds` — card order, non-cancelled bouts, unpriced included. */
export interface EventOdds {
  event: { id: number; slug: string; title: string; org: string; starts_at: string | null; status: string };
  fights: EventOddsRow[];
}

/** One point of `GET /v1/fights/{id}/odds/history` (Pro plans and up). */
export interface OddsHistoryPoint extends OddsPair {
  id: number;
}

/* ── scorecards (the official commission record) ─────────────────────── */

export interface ScorecardRound {
  round: number;
  a: number | null;
  b: number | null;
}

export interface Scorecard {
  judge_id: number | null;
  judge_name: string | null;
  total_a: number | null;
  total_b: number | null;
  winner_fighter_id: number | null;
  is_draw: boolean;
  /**
   * False when the commission published only the outcome: totals are a
   * 1-0 / 1-1 / 0-0 placeholder and `rounds` is empty. Check it before
   * charting.
   */
  scores_known: boolean;
  rounds: ScorecardRound[];
}

export interface Scorecards {
  fight_id: number;
  fighter_a_id: number | null;
  fighter_b_id: number | null;
  decision_type: string | null;
  deductions: unknown[];
  cards: Scorecard[];
  /** Who published the cards: `commission-record` (the athletic-commission /
   * officials-body record), `ufc-official-cards`, or a promotion's own slug
   * (`oktagon-official`, `pfl-official`, `aca-official`); null when empty. */
  source: PublicSource | null;
}

export interface Judge {
  id: number;
  name: string;
  fights?: number;
  rounds_scored?: number;
  /** Rounds this judge scored 10-8 or wider. */
  wide_rounds?: number;
  /** Three-judge cards of theirs where the panel did not agree. */
  split_fights?: number;
  three_judge_fights?: number;
  /** Three-judge cards where this judge alone picked the other corner. */
  lone_dissents?: number;
  /** ISO date of the first / latest card they turned in. */
  first_scored?: string | null;
  last_scored?: string | null;
  /** Promotion slugs they have judged in. */
  orgs?: string[];
  [k: string]: unknown;
}

/** `meta.league` on `judges()` — the whole directory's baseline, never the filtered subset. */
export interface JudgeLeague {
  judges: number;
  /** Judge-cards (one per judge per bout). */
  fights: number;
  rounds_scored: number;
  /** wide rounds / rounds scored. */
  wide_round_rate: number | null;
  /** split / three-judge cards. */
  split_rate: number | null;
  /** lone dissents / three-judge cards. */
  lone_dissent_rate: number | null;
}

/** Another judge's card on the same bout. */
export interface JudgeColleague {
  judge_id: number | null;
  judge_name: string | null;
  total_a: number | null;
  total_b: number | null;
  winner_fighter_id: number | null;
  is_draw: boolean;
}

/** One row of `judgeScorecards(id)`. */
export interface JudgeScorecardRow {
  fight_id: number;
  event: { id: number; slug: string; title: string; org: string; starts_at: string | null };
  fighter_a_id: number | null;
  fighter_b_id: number | null;
  decision_type: string | null;
  /** This judge's own card. */
  card: Scorecard | null;
  /** Three known verdicts and this judge alone differs from both others; null if the panel is not three or a verdict is unknown. */
  lone_dissent: boolean | null;
  /** Three known verdicts that do not all agree; null as above. */
  split: boolean | null;
  colleagues: JudgeColleague[];
}

/* ── fighters ────────────────────────────────────────────────────────── */

export interface FighterSummary {
  id: number;
  slug: string;
  name: string;
  nickname: string | null;
  nationality: string | null;
  /** ISO-3166 alpha-2 derived from `nationality`. */
  country_code: string | null;
  /** A second nationality when the source lists one (display name). */
  second_nationality: string | null;
  /** The promotion's own published roster status, one entry per promotion
   * that publishes one (UFC); `[]` when the fighter is on none. */
  roster: RosterEntry[];
}

/* ── rosters (as published by the promotion) ───────────────────────── */

/** `active` = listed on the promotion's roster, `off_roster` = no longer
 * listed (the promotion does not say why), `retired` = listed as retired. */
export type RosterStatus = 'active' | 'off_roster' | 'retired';

export interface RosterEntry {
  org: string;
  status: RosterStatus;
  /** When we first observed this status; null when it predates our first check. */
  since: string | null;
  /** When the promotion last confirmed it. */
  checked_at: string | null;
}

export interface RosterBout {
  fight_id: number;
  event_id: number;
  event_slug: string;
  event_title: string;
  org: string;
  date: string | null;
}

/** One fighter on a promotion's published roster (`GET /v1/rosters/{org}`). */
export interface RosterRow {
  fighter: Omit<FighterSummary, 'second_nationality' | 'roster'>;
  roster: RosterEntry & { division: string | null };
  last_fight: RosterBout | null;
  next_fight: (RosterBout & { starts_at: string | null }) | null;
}

export type RosterMoveKind = 'signed' | 'left' | 'retired' | 'returned';

/** One confirmed roster move (`GET /v1/rosters/{org}/moves`, the
 * `roster.changed` webhook's `data`). It happened after
 * `previous_checked_at` and at or before `observed_at`. */
export interface RosterMove {
  id: number;
  fighter: Omit<FighterSummary, 'second_nationality' | 'roster'>;
  org: string;
  kind: RosterMoveKind;
  from_status: RosterStatus | null;
  to_status: RosterStatus;
  observed_at: string;
  previous_checked_at: string | null;
  /** Reconstructed from archived profile pages, not observed live. */
  backfilled: boolean;
}

/** Wikimedia Commons / Creative Commons only. Rendering one WITHOUT the
 * `license` + `artist` credit violates the licence, not just our terms. */
export interface FighterImage {
  url: string;
  width: number | null;
  height: number | null;
  license: string | null;
  license_url: string | null;
  artist: string | null;
  source_page: string | null;
}

/** One record in `Fighter.records`: `pro_mma` is the career MMA record, an
 * org key (`ufc`, `one`, `bkfc`) is the record INSIDE that promotion. */
/** `source` / `source_slug` values (2026-09-26): official publishers by slug,
 * every other publisher as `public-records` or `commission-record`. */
export type PublicSource =
  | 'ufcalendar'
  | 'ufc-stats'
  | 'ufc-official'
  | 'ufc-official-cards'
  | 'wikipedia'
  | 'public-records'
  | 'commission-record'
  | `${string}-official`
  | (string & {});

export interface RecordEntry {
  /** "W-L", "W-L-D" or "W-L-D (n NC)" as published. */
  value: string;
  wins: number | null;
  losses: number | null;
  draws: number | null;
  no_contests: number | null;
  /** Who published it: `ufc-stats`, a promotion's `*-official`, `ufcalendar`,
   * or `public-records` (the complete multi-promotion career record). */
  source: PublicSource;
  /** The `career_stats` scope this came from (`pro-mma`, `ufc-only`, …). */
  scope: string;
}

/** `Fighter.stats`: ONE per-minute panel, always the widest sample UFCalendar
 * holds. Read `basis` before quoting a rate — it names the bouts averaged. */
export interface StatsPanel {
  slpm: string | null;
  str_acc: string | null;
  sapm: string | null;
  str_def: string | null;
  td_avg: string | null;
  td_acc: string | null;
  td_def: string | null;
  sub_avg: string | null;
  /** Numeric twins: rates as numbers, percentages as 0–1 fractions. */
  values: {
    slpm: number | null; str_acc: number | null; sapm: number | null; str_def: number | null;
    td_avg: number | null; td_acc: number | null; td_def: number | null; sub_avg: number | null;
  };
  /** `source` is `ufcalendar` (computed from per-fight totals) or `ufc-stats`. */
  basis: { bouts: number; orgs: string[]; source: PublicSource; scope: string };
}

/** Raw per-source row (`Fighter.career_stats`). Prefer `records` / `stats`. */
export interface CareerStats {
  /** `pro-mma`, `ufc-only`, … */
  scope: string;
  /** Who published this row (see `PublicSource`). */
  source: PublicSource;
  record: string | null;
  slpm: string | null;
  str_acc: string | null;
  sapm: string | null;
  str_def: string | null;
  td_avg: string | null;
  td_acc: string | null;
  td_def: string | null;
  sub_avg: string | null;
}

export type PowerIndexView = 'current' | 'movers' | 'peaks';

export interface PowerIndexFighter {
  id: number;
  slug: string;
  name: string;
  nationality: string | null;
}

/** A `current` / `peaks` board row. */
export interface PowerIndexRow {
  position: number;
  fighter: PowerIndexFighter;
  rating: number;
  peak: number;
  peak_at: string | null;
  last_fought_at: string | null;
  fights_rated: number;
  /** Division slug of the fighter's latest bout; null for a catchweight. */
  division: string | null;
}

/** A `view: 'movers'` row: rating change over the window. */
export interface PowerIndexMover {
  position: number;
  fighter: PowerIndexFighter;
  /** Rating at the end of the window. */
  rating: number;
  start_rating: number;
  delta: number;
  fights_in_window: number;
  division: string | null;
}

export interface PowerIndex {
  rating: number;
  peak: number;
  peak_at: string | null;
  fights_rated: number;
  last_fought_at: string | null;
}

export interface Fighter extends FighterSummary {
  /** Other spellings of the name that refer to this fighter (`Alatengheili`
   *  for Heili Alateng), for matching other data sets; `name` is never
   *  repeated. `[]` when none. */
  aliases: string[];
  height_inches: number | null;
  weight_lbs: number | null;
  reach_inches: number | null;
  stance: string | null;
  /** YYYY-MM-DD. */
  dob: string | null;
  team: string | null;
  birthplace: string | null;
  /** Career + per-org records by clean key (`pro_mma`, `ufc`, `amateur_mma`, …). */
  records: Record<string, RecordEntry>;
  /** One stats panel with its `basis`, or null when no real panel exists. */
  stats: StatsPanel | null;
  /** Raw per-source rows; `records` / `stats` are built from these. */
  career_stats: CareerStats[];
  power_index: PowerIndex | null;
  images: FighterImage[];
  /** Next booked bout (not completed/cancelled, event not cancelled); `result` is always null. */
  next_fight?: FighterBout | null;
  /** Most recent completed or no-contest bout. */
  last_fight?: FighterBout | null;
  /** Present only with `include: ['bonuses']`. */
  bonuses?: BonusLedger;
  /** Present only with `include: ['credentials']`. */
  credentials?: FighterCredentials;
}

/** A tracked bout from the fighter's side — the `source: "native"` row of `/history`. */
export interface FighterBout {
  source: 'native';
  fight_id: number;
  event_id: number;
  event_title: string;
  event_slug: string;
  org_slug: string;
  /** YYYY-MM-DD (UTC). */
  date: string | null;
  opponent_id: number | null;
  opponent_name: string | null;
  opponent_slug: string | null;
  result: 'win' | 'loss' | 'draw' | 'nc' | null;
  method: string | null;
  round: number | null;
  time: string | null;
  weight_class: string | null;
  is_title: boolean;
  sport: string | null;
}

export type BonusAward = 'fotn' | 'potn' | 'kotn' | 'sotn';

/** UFC post-fight bonus ledger: FOTN credits both corners, the rest the winner. Counts only, no dollars. */
export interface BonusLedger {
  org: 'ufc';
  total: number;
  counts: Record<BonusAward, number>;
  /** Newest first. */
  fights: { fight_id: number; event_slug: string; date: string | null; awards: BonusAward[] }[];
}

export type FighterInclude = 'bonuses' | 'credentials';

/** `confirmed` = an official body or 2+ independent sources; `reported` = one credible outlet. */
export type CredentialConfidence = 'confirmed' | 'reported';

/** One combat-sports credential (belt, medal, title, national team, base style…). */
export interface FighterCredential {
  /** belt-rank · competition-result · professional-title · national-team · base-style · training-started · athletic-education · sports-club · award · sport-rank · record */
  kind: string;
  discipline: string | null;
  competition: string | null;
  placement: string | null;
  rank: string | null;
  year: number | null;
  /** Kind-specific extras (awarded_by, degree, org_name, level, club…). */
  detail: Record<string, unknown> | null;
  note: string | null;
  /** Public reference URLs behind the claim (Wikipedia, the promotion's own
   * pages, official bodies). May be empty: only public references are listed. */
  sources: string[];
  confidence: CredentialConfidence;
}

/** One camp link: gym, coach, training partner or manager. */
export interface FighterAffiliation {
  kind: 'gym' | 'coach' | 'training-partner' | 'manager' | string;
  name: string;
  role: string | null;
  /** current · former */
  status: string | null;
  is_primary: boolean;
  location: string | null;
  gym: string | null;
  discipline: string | null;
  relationship: string | null;
  as_of: string | null;
  period: string | null;
  note: string | null;
  sources: string[];
  confidence: CredentialConfidence;
}

/** `include: ['credentials']` — researched by UFCalendar from public sources; verify before republishing. */
export interface FighterCredentials {
  credentials: FighterCredential[];
  affiliations: FighterAffiliation[];
}

/** One line of `GET /v1/fighters/{id}/history` — native bouts and the wider
 * career record merged into one multi-promotion timeline. */
export interface CareerBout {
  source: 'native' | 'history';
  date: string | null;
  /** One vocabulary across native and history rows (2026-09-24). */
  status: 'win' | 'loss' | 'draw' | 'no_contest' | 'cancelled' | 'upcoming' | 'unknown';
  /** Raw result word as stored; prefer `status`. */
  result: string | null;
  opponent: { id: number | null; slug: string | null; name: string | null } | null;
  opponent_id: number | null;
  opponent_slug: string | null;
  opponent_name: string | null;
  fight_id: number | null;
  event_id: number | null;
  event_slug: string | null;
  event_title: string | null;
  event_name: string | null;
  org_slug: string | null;
  is_title: boolean | null;
  competition_level: string | null;
  /** `ufcalendar` on native rows; else an official publisher's slug or `public-records`. */
  source_slug: PublicSource | null;
  method: string | null;
  method_normalized: MethodNormalized | null;
  round: number | null;
  time: string | null;
  time_seconds: number | null;
  weight_class: string | null;
  sport: string | null;
  /** UFCalendar fantasy points for this fighter's corner — settled
   * launch-promotion bouts with per-fight totals; null otherwise. */
  fantasy_points: number | null;
  [k: string]: unknown;
}

/* ── rankings ────────────────────────────────────────────────────────── */

export interface RankingEntry {
  /** 0 = champion. Ties are real. */
  rank: number;
  is_champion: boolean;
  fighter_id: number | null;
  fighter_slug: string | null;
  name: string;
  /** The same reference shape cards carry (2026-09-24). */
  fighter: { id: number; slug: string | null; name: string } | null;
  nationality?: string | null;
  /** ISO-3166 alpha-2. */
  country_code?: string | null;
  /** Previous rank − current rank (positive = moved up); null when not on the previous board. Absent on /champions. */
  movement?: number | null;
  /** On this division's board but not on the previous snapshot's. Absent on /champions. */
  is_new?: boolean;
}

/** A rank-0 row of an org's latest official board. */
export interface Champion extends RankingEntry {
  org: string;
  division: string;
  snapshot_date: string;
}

export interface RankingDivision {
  division: string;
  entries: RankingEntry[];
}

/** Point-in-time board: valid until superseded. */
export interface RankingsBoard {
  org: string;
  board: string;
  snapshot_date: string;
  divisions: RankingDivision[];
}

/* ── stats (the Record Book) ─────────────────────────────────────────── */

/** What a board ranks: fighters (`career`), performances (`single_fight`,
 *  `round`), weight classes (`division`) or cards (`event`). */
export type StatScope = 'career' | 'single_fight' | 'round' | 'division' | 'event';

/** A board's registry entry (`meta.metric` on `/v1/stats/leaders`). */
export interface StatMetric {
  slug: string;
  scope: StatScope;
  category: 'fights' | 'time' | 'striking' | 'grappling' | 'records';
  /** Ranking order, not a verdict. */
  direction: 'asc' | 'desc';
  unit: 'count' | 'seconds' | 'minutes' | 'rate' | 'per_minute' | 'per_15_minutes';
  has_secondary: boolean;
  /** What `value_secondary` is, e.g. `{ unit: 'count', label: 'attempted' }`. */
  secondary: { unit: string; label: string } | null;
}

/** One row of a stat leaderboard. */
export interface LeaderboardRow {
  /** The rollup's own position. */
  rank: number;
  value: number;
  value_secondary: number | null;
  /** Bouts (or fighters) behind the value. */
  sample_n: number;
  /** Null on event and division boards. */
  fighter: { id: number; slug: string; name: string; nationality: string | null } | null;
  division: string | null;
  round_number: number | null;
  /** Single-fight and round boards: the bout the performance came from. */
  fight: {
    id: number;
    event: { id: number; slug: string; title: string; starts_at: string | null } | null;
    opponent: { id: number; slug: string; name: string } | null;
  } | null;
  /** Event boards: the card the row IS. */
  event: { id: number; slug: string; title: string; starts_at: string | null } | null;
  /** Equal values are a tie: the group's first rank. */
  display_rank: number;
  tied: boolean;
}

/** One category of `GET /v1/stats/record-book`. */
export interface RecordBookSection {
  category: StatMetric['category'];
  boards: Array<{ metric: StatMetric; rows: LeaderboardRow[] }>;
}

/** `GET /v1/orgs/{slug}/divisions/{division}`. */
export interface OrgDivision {
  org: string;
  division: { slug: string; name: string; weight_limit_lbs: number | null };
  /** The official board for this division, or null where none is published. */
  rankings: (Omit<RankingsBoard, 'divisions'> & RankingDivision) | null;
  upcoming: FightSearchRow[];
  recent: FightSearchRow[];
  roster: Array<{
    id: number;
    slug: string;
    name: string;
    nickname: string | null;
    nationality: string | null;
    last_fought_at: string | null;
  }>;
}

/** A fighter reference inside the composite payloads. */
export interface FighterRef {
  id: number;
  slug: string;
  name: string;
}

/* ── compare ─────────────────────────────────────────────────────────── */

/** One completed bout from one fighter's side (`head_to_head`, `common_opponents`). */
export interface CompareBout {
  fight_id: number;
  event: { id: number; slug: string; title: string; starts_at: string | null };
  weight_class: string | null;
  is_title: boolean;
  is_main: boolean;
  opponent: { id: number; name: string | null; slug: string | null } | null;
  outcome: 'win' | 'loss' | 'draw' | 'nc';
  winner_fighter_id: number | null;
  method: string | null;
  round: number | null;
  time: string | null;
}

/** Per-fight averages over every completed bout with per-fight totals. */
export interface CompareAggregates {
  fights_analyzed: number;
  avg_sig_strikes: number | null;
  avg_takedowns: number | null;
  avg_control_time_sec: number | null;
  max_sig_strikes: number | null;
  max_takedowns: number | null;
  /** Whole percents; null when nothing was logged. */
  location_pct: { head: number; body: number; leg: number } | null;
  position_pct: { distance: number; clinch: number; ground: number } | null;
}

/** `GET /v1/compare?a=&b=`. */
export interface Compare {
  a: Omit<Fighter, 'records' | 'stats' | 'career_stats' | 'power_index' | 'images' | 'next_fight' | 'last_fight' | 'bonuses' | 'credentials'> & { age: number | null };
  b: Omit<Fighter, 'records' | 'stats' | 'career_stats' | 'power_index' | 'images' | 'next_fight' | 'last_fight' | 'bonuses' | 'credentials'> & { age: number | null };
  career_stats: { a: CareerStats[]; b: CareerStats[] };
  aggregates: { a: CompareAggregates; b: CompareAggregates };
  /** The last five settled entries of each merged timeline. */
  recent_form: { a: CareerBout[]; b: CareerBout[] };
  win_streak: { a: number; b: number };
  /** Previous meetings, from `a`'s side. */
  head_to_head: CompareBout[];
  common_opponents: Array<{ opponent: { id: number; name: string; slug: string | null }; a_fight: CompareBout; b_fight: CompareBout }>;
  booked_bout: {
    fight_id: number;
    event: EventRef;
    weight_class: string | null;
    is_title: boolean;
    fighter_a_id: number;
    fighter_b_id: number;
  } | null;
  /** UFCalendar model output for the booked bout, oriented to `a` (UFC only). Not betting advice. */
  prediction: { win_probability_a: number; win_probability_b: number; model_version: string; generated_at: string | null } | null;
  power_index: { a: PowerIndex | null; b: PowerIndex | null; win_probability_a: number | null };
}

/* ── event storylines ────────────────────────────────────────────────── */

export type StorylineTag =
  | { kind: 'title' }
  | { kind: 'eliminator' }
  | { kind: 'coin_flip' }
  | { kind: 'both_streaking'; a: number; b: number }
  | { kind: 'finishers'; pct: number }
  | { kind: 'trilogy_decider'; wins: number }
  | { kind: 'rematch'; a_wins: number; b_wins: number };

export type ProbabilitySource = 'model' | 'power_index';

/** A corner on the storylines card: rank on the event date (0 = champion)
 * and a signed streak (negative = consecutive losses). */
export interface StorylineCorner extends FighterRef {
  rank: number | null;
  streak: number;
}

/** `GET /v1/events/{idOrSlug}/storylines`. */
export interface EventStorylines {
  event: { id: number; slug: string; title: string; org: string; starts_at: string | null; status: string };
  summary: {
    title_fights: number;
    ranked_fighters: number;
    champions: number;
    closest_bout: { fight_id: number; win_probability_a: number; probability_source: ProbabilitySource } | null;
  };
  fights: Array<{
    fight_id: number;
    ordering: number | null;
    card_section: string | null;
    weight_class: string | null;
    is_title: boolean;
    is_main: boolean;
    fighter_a: StorylineCorner;
    fighter_b: StorylineCorner;
    win_probability_a: number | null;
    probability_source: ProbabilitySource | null;
    tags: StorylineTag[];
  }>;
  card: {
    avg_age: number | null;
    tallest: { fighter: FighterRef; height_inches: number } | null;
    longest_reach: { fighter: FighterRef; reach_inches: number } | null;
    nations: Array<{ country: string; count: number }>;
    streak_leaders: Array<{ fighter: FighterRef; streak: number }>;
    debuts: FighterRef[];
    returns: Array<{ fighter: FighterRef; months: number }>;
    fastest_finish: { fighter: FighterRef; time: string } | null;
  };
}

/* ── matchmaker ──────────────────────────────────────────────────────── */

/** One corner of a matchmaker slip. */
export interface MatchmakerCorner {
  id: number;
  slug: string;
  name: string;
  nationality: string | null;
  /** Official rank: 0 = champion, null = unranked. */
  rank: number | null;
  power_index: number | null;
  /** Signed run of results: +3 = three straight wins, -2 = two losses. */
  streak: number;
  /** Already booked against someone else on an upcoming card. */
  booked: boolean;
}

/** Why a pairing scored — `kind` plus the numbers some kinds carry. */
export type MatchmakerTag =
  | { kind: 'title' | 'eliminator' | 'coinFlip' | 'unfinishedBusiness' | 'booked' | 'unrankedGem' | 'bounceBack' | 'steppingUp' | 'bothDue' | 'styleClash' }
  | { kind: 'bothStreaking'; a: number; b: number }
  | { kind: 'finishers'; pct: number }
  | { kind: 'trilogyDecider'; wins: number }
  | { kind: 'rematch'; aWins: number; bWins: number };

/** A row of `GET /v1/matchmaker/{org}`. */
export interface Matchup {
  /** `lo-hi` fighter ids. */
  key: string;
  division: string;
  /** Red corner — the better-credentialed side. */
  a: MatchmakerCorner;
  b: MatchmakerCorner;
  /** 0–100. */
  score: number;
  /** Power Index win probability of corner a. */
  win_probability_a: number;
  tags: MatchmakerTag[];
}

/** `GET /v1/matchmaker/next/{fighter}`. */
export interface WhosNext {
  subject: MatchmakerCorner & { days_since_last: number | null };
  org: string;
  division: string;
  suggestions: Array<{
    opponent: MatchmakerCorner;
    win_probability_subject: number;
    score: number;
    tags: MatchmakerTag[];
  }>;
  /** The bout already booked, or null. */
  booked_next: {
    opponent: { id: number; slug: string; name: string } | null;
    event: { id: number; slug: string; title: string; org: string; starts_at: string | null };
  } | null;
  rankings_date: string | null;
}

/* ── year in review ──────────────────────────────────────────────────── */

type YearFighter = { id: number; name: string; slug: string | null };
type YearEvent = { slug: string; title: string; starts_at: string | null };

/** `GET /v1/stats/years/{year}`. */
export interface YearStats {
  year: number;
  /** The promotions counted. */
  orgs_scope: string[];
  events_completed: number;
  title_fights: number;
  methods: { ko: number; sub: number; dec: number; other: number; total: number };
  divisions: Array<{ weight_class: string; fights: number; ko: number; sub: number }>;
  fastest_finishes: Array<{
    fight_id: number; seconds: number; time: string; method: string | null;
    event: YearEvent; winner: YearFighter; loser: YearFighter;
  }>;
  upsets: Array<{ fight_id: number; win_probability: number; winner: YearFighter | null; opponent: YearFighter | null; event: YearEvent }>;
  climbers: Array<{ fighter: YearFighter | null; fights: number; gain: number }>;
  busiest: Array<{ fighter: YearFighter | null; fights: number; wins: number }>;
  orgs: Array<{ slug: string; name: string; events: number; fights: number }>;
  countries: Array<{ country: string; events: number }>;
  judges: Array<{ judge_id: number; name: string; fights: number }>;
}

/* ── plans (the one open endpoint) ───────────────────────────────────── */

export interface Plan {
  key: string;
  name: string;
  price_monthly_usd: number;
  price_yearly_usd: number;
  requests_per_month: number;
  rpm: number;
  key_limit: number;
  features: string[];
  checkout_url: string;
}

export interface Plans {
  currency: string;
  plans: Plan[];
  /** The permanent free plan (2026-10-29): 100 requests a month, no card, never expires. */
  free_plan: {
    requests_per_month: number;
    rpm: number;
    key_limit: number;
    card_required: boolean;
    expires: boolean;
    start_url: string;
  };
  mcp: {
    url: string;
    transport: string;
    auth: string[];
    oauth_metadata: string;
    protected_resource_metadata: string;
  };
  links: Record<string, string>;
}

/* ── misc ────────────────────────────────────────────────────────────── */

export interface BroadcastRight {
  country: string;
  provider: string;
  kind: string | null;
  url: string | null;
  note_key?: string | null;
  /** `null` = the org-wide deal; `dwcs` / `rtufc` = that UFC sub-series only. */
  series?: RightsSeries | null;
  [k: string]: unknown;
}

/** UFC sub-series with their own rights grid (`series=` on `broadcastRights`). */
export type RightsSeries = 'dwcs' | 'rtufc';

/** One provider in a country on `GET /v1/events/{idOrSlug}/watch`. */
export interface WatchProvider {
  provider: string;
  kind: string;
  url: string | null;
  note_key: string | null;
  /** True when the event's own listing names this provider. */
  event_confirmed: boolean;
  rank: number;
}

/** `GET /v1/events/{idOrSlug}/watch`: who airs one event, per country. */
export interface EventWatch {
  event: {
    id: number;
    slug: string;
    title: string;
    org: string;
    starts_at: string | null;
    main_card_at: string | null;
    prelims_at: string | null;
    early_prelims_at: string | null;
    tz: string | null;
    status: string;
    is_ppv: boolean;
  };
  /** The sub-series whose grid applies, or null for an ordinary card. */
  series: RightsSeries | null;
  /** `WORLD` first, then ISO order. */
  countries: Array<{ country: string; providers: WatchProvider[] }>;
}

/** A judge whose card disagrees with the official result. */
export interface DissentingJudge {
  judge_id: number | null;
  judge_name: string | null;
  total_a: number | null;
  total_b: number | null;
  winner_fighter_id: number | null;
  is_draw: boolean;
  scores_known: boolean;
}

/** One row of `GET /v1/scorecards/splits`. */
export interface SplitDecisionRow extends Fight {
  event: EventRef;
  decision_type: string | null;
  /** Null on a draw. */
  official_winner_fighter_id: number | null;
  cards: Scorecard[];
  dissenting_judges: DissentingJudge[];
}

export interface WebhookEndpoint {
  id: number;
  url: string;
  events: string[];
  /** Returned ONCE, on create and on rotate. */
  secret?: string;
  disabled?: boolean;
  created_at?: string | null;
  [k: string]: unknown;
}

export interface Usage {
  tier: string;
  /** "YYYYMM" (legacy) and "YYYY-MM". */
  month: string;
  period: string;
  requests_used: number;
  requests_limit: number;
  rpm_limit: number;
  /** Epoch seconds (legacy) and ISO-8601. */
  reset: number;
  reset_at: string;
  [k: string]: unknown;
}

/** One bout of `GET /v1/events/{id}/pickem`. */
export interface PickemSplit {
  fight_id: number;
  fighter_a: { id: number; slug: string; name: string } | null;
  fighter_b: { id: number; slug: string; name: string } | null;
  picks_a: number;
  picks_b: number;
  total: number;
  /** Percentage (0–100, one decimal) of picks on corner a; null when nobody picked. */
  pct_a: number | null;
}

/** `GET /v1/events/{id}/pickem` — UFCalendar community pick'em: crowd sentiment, not a market and not a forecast. */
export interface EventPickem {
  event: { id: number; slug: string; title: string; org: string; starts_at: string | null; status: string };
  /** Card order, non-cancelled bouts. */
  fights: PickemSplit[];
}

/** The 13 site languages an article is served in. */
export type ArticleLocale = 'en' | 'es' | 'pt' | 'de' | 'fr' | 'tr' | 'ru' | 'ka' | 'ja' | 'ko' | 'pl' | 'sr' | 'zh';

/** One row of `GET /v1/articles`. */
export interface ArticleSummary {
  slug: string;
  /** The canonical page on www.ufcalendar.com in the requested language. */
  url: string;
  title: string;
  description: string;
  author_name: string;
  tags: string[];
  published_at: string | null;
  /** The language actually served (English when no translation exists). */
  locale: ArticleLocale;
}

/** `GET /v1/articles/{slug}`. */
export interface Article {
  slug: string;
  url: string;
  title: string;
  description: string;
  author_name: string;
  author_slug: string | null;
  tags: string[];
  published_at: string | null;
  /** Markdown, with the site's client-only widgets removed. */
  body_md: string;
  /** Requested language. */
  locale: ArticleLocale;
  /** Delivered language: the translation when one exists, English otherwise. */
  served_locale: ArticleLocale;
}

/* ── fantasy points + stats quality ─────────────────────────────────── */

/** Points per scoring category; a null category scored nothing. */
export interface FantasyBreakdown {
  /** Total strikes landed × 0.2. */
  strikes: number | null;
  /** Significant strikes landed × 0.2 (on top of the total-strike point). */
  sig_strikes: number | null;
  /** Control time × 0.03 per second. */
  control: number | null;
  /** Takedowns landed × 5. */
  takedowns: number | null;
  /** Reversals × 5. */
  reversals: number | null;
  /** Knockdowns × 10. */
  knockdowns: number | null;
  /** R1 finish 90 · R2 70 · R3 45 · R4/R5 40 · decision win 30; 0 for a loss, draw, NC or DQ win. */
  win_bonus: number | null;
  /** 25 for a finish inside the first 60 s of round 1. */
  quick_win_bonus: number | null;
}

/** UFCalendar fantasy points for one corner of one bout. */
export interface Fantasy {
  points: number;
  breakdown: FantasyBreakdown;
  /** false = a stat is missing or the bout is not settled; `points` is then a floor. */
  complete: boolean;
}

/** One corner's per-fight totals (`GET /v1/fights/{id}/stats`). */
export interface FightStatLine {
  fighter_id: number;
  fighter_position: number;
  corner: 'a' | 'b' | null;
  knockdowns: number | null;
  sig_strikes_landed: number | null;
  sig_strikes_attempted: number | null;
  total_strikes_landed: number | null;
  total_strikes_attempted: number | null;
  takedowns_landed: number | null;
  takedowns_attempted: number | null;
  submission_attempts: number | null;
  reversals: number | null;
  control_time_sec: number | null;
  fantasy: Fantasy;
  [k: string]: unknown;
}

/** `meta.quality` on `GET /v1/fights/{id}/stats` (read `lastMeta.quality`). */
export interface StatsQuality {
  has_totals: boolean;
  has_rounds: boolean;
  has_position_data: boolean;
  /** Round sums of sig strikes / takedowns / knockdowns equal the totals; null with no rounds. */
  rounds_sum_matches_totals: boolean | null;
}

/* ── referees ───────────────────────────────────────────────────────── */

export interface Referee {
  /** A slug of the name — spelling variants fold together. */
  slug: string;
  name: string;
  bouts: number;
  orgs: string[];
  by_org: Array<{ org: string; bouts: number }>;
  first_bout: string | null;
  last_bout: string | null;
  /** (KO/TKO + submission) / bouts, 0–1. */
  finish_rate: number | null;
  methods: { ko_tko: number; submission: number; decision: number; other: number };
  avg_fight_time_sec: number | null;
}

/** One row of `GET /v1/referees/{slug}/fights`: a bout plus its event. */
export type RefereeFightRow = FightSearchRow;

/* ── coverage ───────────────────────────────────────────────────────── */

export interface CoverageCounts {
  events: number;
  fights_completed: number;
  fights_with_stats: number;
  fights_with_rounds: number;
  fights_with_scorecards: number;
  fights_with_odds: number;
  stats_rate: number | null;
  rounds_rate: number | null;
  scorecards_rate: number | null;
  odds_rate: number | null;
}

export interface CoverageYear extends CoverageCounts {
  year: number;
}

/** One promotion's row of `GET /v1/coverage`. */
export interface OrgCoverage {
  org: string;
  last_result_at: string | null;
  totals: CoverageCounts;
  /** Newest first. */
  years: CoverageYear[];
}

/* ── in-fight log + position stats (Pro and Business; settled UFC bouts) ─ */

/** Why the referee stopped the action, as the log labels it. `eye_poke` and
 *  `low_blow` are fouls; `doctor` is a doctor check; `generic` is everything
 *  else — a lost mouthpiece, a replay, but also any foul the log has no label
 *  for. A `generic` stoppage is a foul only when `is_foul` says so. */
export type StoppageReason = 'eye_poke' | 'low_blow' | 'doctor' | 'generic';

/** What the foul was. `eye_poke` and `low_blow` come labelled from the log;
 *  the rest are read from the commission's deduction reason or the official
 *  result detail: `illegal_knee` (a knee to a grounded opponent),
 *  `illegal_kick` (an upkick, a soccer kick or a stomp), `headbutt`,
 *  `illegal_strike` (back of the head, spine, 12-6 elbow), `fence` (grabbing
 *  the fence or cage), `biting`, and `other` when the record names no foul
 *  this vocabulary covers. */
export type FoulKind =
  | 'eye_poke'
  | 'low_blow'
  | 'illegal_knee'
  | 'illegal_kick'
  | 'headbutt'
  | 'illegal_strike'
  | 'fence'
  | 'biting'
  | 'other';

/** Which record confirms the foul: `log` = the in-fight log's own eye-poke /
 *  low-blow row; `deduction` = the athletic commission took a point for it;
 *  `result` = the bout ended on it (a disqualification, or a "could not
 *  continue" / no contest whose official detail describes a foul). */
export type FoulBasis = 'log' | 'deduction' | 'result';

/** The fighter who committed the foul. */
export interface FoulCommitter {
  fighter_id: number;
  corner: 'a' | 'b' | null;
}

/** One row of the official in-fight log. */
export interface TimelineAction {
  /** The log's own action name (open vocabulary): `round_start`, `round_end`,
   *  `takedown`, `takedown_attempt`, `knockdown`, `submission_attempt`,
   *  `reversal`, `round_pause`, `pause_reason_eye_poke`, `round_unpause` … */
  type: string;
  round: number | null;
  /** Seconds elapsed in the round. */
  elapsed_sec: number | null;
  at: string | null;
  /** On a `pause_reason_eye_poke` / `pause_reason_low_blow` row: the fighter
   *  who COMMITTED the foul. */
  fighter_id: number | null;
  corner: 'a' | 'b' | null;
}

/** One referee stoppage: the pause, its reason and the resume, paired — and,
 *  when a record confirms it, the foul behind it. */
export interface TimelineStoppage {
  round: number | null;
  /** Seconds elapsed in the round when the action was stopped. */
  elapsed_sec: number | null;
  at: string | null;
  /** null when the bout never resumed. */
  resumed_at: string | null;
  /** Real seconds stopped (the fight clock is stopped). */
  duration_sec: number | null;
  /** null = logged before reasons were recorded (before 2018-12-08). */
  reason: StoppageReason | null;
  /** true when a record confirms this stoppage was for a foul: a labelled
   *  `eye_poke` / `low_blow`, or a `generic` / unlabelled stoppage tied to a
   *  commission point deduction or to the foul the bout ended on. A `generic`
   *  stoppage with no such record is false. */
  is_foul: boolean;
  /** The confirmed foul; null when `is_foul` is false. */
  foul: FoulKind | null;
  /** null when `is_foul` is false. */
  foul_basis: FoulBasis | null;
  /** The fighter who committed the foul. null when it is not a foul, or when
   *  no record names the fighter (an accidental clash of heads). */
  committed_by: FoulCommitter | null;
  /** Points the commission deducted for this foul; 0 when none. */
  points_deducted: number;
  /** true when the bout ended on this foul (a disqualification or a "could
   *  not continue"). */
  ended_bout: boolean;
}

/** One confirmed foul. A foul is listed once: a deduction for a logged low
 *  blow adds its points to that foul, and a result that names a foul already
 *  listed marks it `ended_bout`. */
export interface FoulIncident {
  foul: FoulKind;
  basis: FoulBasis;
  /** null when no record names the fighter. */
  committed_by: FoulCommitter | null;
  round: number | null;
  /** Seconds elapsed in the round. null when no stoppage in the log is tied
   *  to the foul (a point deducted for grabbing the fence with no pause
   *  logged). */
  elapsed_sec: number | null;
  /** Real seconds the bout was stopped for it; null when unmeasured. */
  stoppage_sec: number | null;
  points_deducted: number;
  ended_bout: boolean;
}

/** Fouls one corner COMMITTED in the bout. A recorded foul is not a ruling
 *  on intent. */
export interface FoulTally {
  fighter_id: number | null;
  /** Eye pokes this fighter committed that stopped the action. */
  eye_pokes: number;
  /** Low blows this fighter committed that stopped the action. */
  low_blows: number;
  /** Every other confirmed foul this fighter committed (see `FoulKind`). */
  other: number;
  /** `eye_pokes` + `low_blows` + `other`. */
  total: number;
  /** Points the commission took from this fighter in the bout. */
  points_deducted: number;
  /** Real seconds the bout was stopped for this fighter's fouls. */
  stoppage_sec: number;
}

/** `GET /v1/fights/{id}/timeline`. `lastMeta.has_stoppage_reasons` is false
 *  on a card before 2018-12-08. */
export interface FightTimeline {
  /** Round length in seconds (300 for MMA) — the scale `elapsed_sec` runs on. */
  round_seconds: number;
  /** Every logged action, in the order it happened. */
  actions: TimelineAction[];
  /** Referee stoppages, in order. */
  stoppages: TimelineStoppage[];
  /** Every confirmed foul of the bout in fight order — including fouls with
   *  no stoppage in the log and fouls nobody is named for. */
  incidents: FoulIncident[];
  fouls: { a: FoulTally; b: FoulTally };
}

export interface StrikeCount {
  landed: number | null;
  attempted: number | null;
}

export interface StrikesByTarget {
  head: StrikeCount;
  body: StrikeCount;
  leg: StrikeCount;
}

/** One fighter's position stats for a bout or a round. `null` = not tracked
 *  for that bout; `0` = a real zero. */
export interface PositionStatLine {
  fighter_id: number | null;
  corner: 'a' | 'b' | null;
  /** Shared by both fighters: standing = distance + clinch; standing + ground = fight time. */
  time: {
    standing_sec: number | null;
    distance_sec: number | null;
    clinch_sec: number | null;
    ground_sec: number | null;
    neutral_sec: number | null;
  };
  /** THIS fighter's control: total = clinch + ground; ground = back + mount + side + half guard + guard + misc. */
  control: {
    total_sec: number | null;
    clinch_sec: number | null;
    ground_sec: number | null;
    back_sec: number | null;
    mount_sec: number | null;
    side_sec: number | null;
    half_guard_sec: number | null;
    guard_sec: number | null;
    misc_ground_sec: number | null;
  };
  /** Significant strikes by position, then target. */
  sig_strikes: { distance: StrikesByTarget; clinch: StrikesByTarget; ground: StrikesByTarget };
  total_strikes: { head: StrikeCount; body: StrikeCount; leg: StrikeCount; clinch: StrikeCount; ground: StrikeCount };
}

/** `GET /v1/fights/{id}/positions`. `lastMeta.official` is true once every
 *  line is the official post-fight figure. */
export interface FightPositions {
  /** The whole bout: corner a, then b. Empty when positions were not tracked. */
  totals: PositionStatLine[];
  rounds: Array<{ round: number; fighters: PositionStatLine[] }>;
}

export interface FoulCounts {
  /** `eye_pokes` + `low_blows` + `other`. */
  total: number;
  eye_pokes: number;
  low_blows: number;
  /** Every other confirmed foul (see `FoulKind`). */
  other: number;
}

export interface DisciplineIncident {
  fight_id: number;
  date: string;
  event: { slug: string; title: string };
  opponent: { slug: string | null; name: string | null };
  /** `committed` = by this fighter; `drawn` = by the opponent. */
  role: 'committed' | 'drawn';
  /** What the foul was. */
  reason: FoulKind;
  basis: FoulBasis;
  round: number | null;
  /** Seconds elapsed in the round; null when no stoppage in the log is tied
   *  to the foul. */
  elapsed_sec: number | null;
  /** Real seconds the bout was stopped; null if it never resumed or was not
   *  timed. */
  stoppage_sec: number | null;
  /** Points the commission deducted for it; 0 when none. */
  points_deducted: number;
  /** true when the bout ended on this foul. */
  ended_bout: boolean;
}

/** `GET /v1/fighters/{slug}/discipline` — confirmed fouls in a fighter's UFC
 *  bouts: the log's eye pokes and low blows, plus any other foul a commission
 *  point deduction or the official result confirms. A recorded foul is not a
 *  ruling on intent. */
export interface FighterDiscipline {
  /** Settled UFC bouts since the coverage date that carry an in-fight log. */
  tracked_fights: number;
  /** Seconds fought across those bouts. */
  cage_seconds: number;
  committed: FoulCounts;
  drawn: FoulCounts;
  /** Points the commission has taken from THIS fighter across those bouts. */
  points_deducted: number;
  /** Real seconds bouts were stopped for THIS fighter's fouls. */
  stoppage_sec: number;
  /** Fouls committed per 15 minutes of cage time. null under 5 tracked bouts
   *  or 30 minutes of cage time. */
  fouls_per_15: number | null;
  /** Every confirmed foul this fighter committed or drew, most recent first. */
  incidents: DisciplineIncident[];
}

export type ControlPosition = 'back' | 'mount' | 'side' | 'half_guard' | 'guard' | 'clinch';

/** `GET /v1/fighters/{slug}/positions` — where a fighter's bouts happen. */
export interface FighterPositions {
  tracked_fights: number;
  cage_seconds: number;
  time: {
    distance_sec: number;
    clinch_sec: number;
    ground_sec: number;
    /** Shares of `cage_seconds`, 0–1. */
    distance_share: number | null;
    clinch_share: number | null;
    ground_share: number | null;
  };
  control: {
    for_sec: number;
    against_sec: number;
    by_position: Array<{ position: ControlPosition; for_sec: number; against_sec: number }>;
  };
}

/* ── official weigh-ins (Hobby plans and up) ─────────────────────────── */

/** One corner's official weigh-in on one bout. Weights are in pounds, as
 *  published by the promotion. */
export interface WeighInCorner {
  corner: 'a' | 'b';
  fighter: { id: number | null; slug: string | null; name: string | null };
  /** The weight the fighter made at the official weigh-in. null when none is
   *  on record for this corner. */
  weight_lbs: number | null;
  /** The limit they had to make when they stepped on the scale: the agreed
   *  catchweight, else the top of the division. A fighter whose miss got the
   *  bout rebooked at a catchweight or in a heavier division keeps the limit
   *  the bout was contracted at, so the miss still counts. null when the bout
   *  has no upper limit on record. */
  limit_lbs: number | null;
  /** Pounds allowed over `limit_lbs`: 1 for a non-title bout, 0 for a title bout. */
  allowance_lbs: number | null;
  /** true when the weight is over `limit_lbs` + `allowance_lbs`. null when
   *  there is no limit to judge against. */
  missed_weight: boolean | null;
  /** How far over the heaviest passing weight (`limit_lbs` + `allowance_lbs`);
   *  0 when the fighter made weight. */
  over_by_lbs: number | null;
}

/** One bout's official weigh-in: a row of `GET /v1/events/{slug}/weigh-ins`
 *  and the body of `GET /v1/fights/{id}/weigh-ins`. */
export interface FightWeighIn {
  fight_id: number;
  /** Position on the card. */
  ordering: number | null;
  card_section: string | null;
  weight_class: string | null;
  is_title: boolean;
  status: string | null;
  /** The agreed catchweight, when the bout was made at one. */
  catchweight_lbs: number | null;
  /** Both corners, `a` then `b`. */
  fighters: WeighInCorner[];
}

/** One row of `GET /v1/fighters/{slug}/weigh-ins`: one of a fighter's
 *  official weigh-ins, newest first. */
export interface FighterWeighIn {
  fight_id: number;
  /** UTC day of the card, `YYYY-MM-DD`. */
  date: string | null;
  event: WebhookEventRef;
  weight_class: string | null;
  is_title: boolean;
  status: string | null;
  /** The fighter's own corner on that bout. */
  corner: 'a' | 'b';
  weight_lbs: number;
  limit_lbs: number | null;
  allowance_lbs: number;
  missed_weight: boolean | null;
  over_by_lbs: number | null;
  opponent: {
    id: number | null;
    slug: string | null;
    name: string | null;
    weight_lbs: number | null;
    missed_weight: boolean | null;
  };
}

/* ── Fight DNA (Hobby plans and up) ──────────────────────────────────── */

/** The 15 Fight DNA skills. */
export type DnaSkill =
  | 'power' | 'boxing' | 'kicks' | 'accuracy' | 'striking_defense' | 'output'
  | 'takedowns' | 'takedown_defense' | 'top_control' | 'submissions' | 'ground_defense'
  | 'chin' | 'cardio' | 'speed' | 'strength';
/** Today, or the best stretch of the career. */
export type DnaDate = 'now' | 'peak';
/** 0–100 on one scale for every MMA promotion and division: 50 = the average
 *  UFC fighter with three or more UFC bouts. */
export type DnaScores = Record<DnaSkill, number>;
export type DnaArchetype =
  | 'submission_ace' | 'pressure_wrestler' | 'grappling_specialist' | 'knockout_artist'
  | 'volume_striker' | 'striking_technician' | 'complete_fighter';
export type DnaTraitKey =
  | 'one_shot_power' | 'takedown_machine' | 'sub_threat' | 'bottomless_tank' | 'iron_chin' | 'kick_weapon'
  | 'hard_to_hit' | 'hard_to_take_down' | 'top_pressure' | 'sniper' | 'high_output' | 'escape_artist';
/** The years of the best stretch; null when the peak is now. */
export type DnaPeakYears = { from: number; to: number } | null;

/** `GET /v1/fighters/{slug}/dna` — 15 skills today and at the peak of the
 *  career. UFCalendar's own estimate from fight statistics; not a promotion's
 *  rating and not a prediction. */
export interface FighterDna {
  fighter: { id: number; slug: string; name: string };
  division: string | null;
  /** Fought, or is booked, within the last two years. */
  active: boolean;
  /** MMA bouts the scores are read from. */
  bouts: number;
  last_fight_year: number;
  now: DnaScores;
  peak: DnaScores;
  /** True when the best stretch is the current one (`now` equals `peak`). */
  at_peak: boolean;
  peak_years: DnaPeakYears;
  /** The skill that fell the most since the peak (5 points or more). */
  biggest_drop: { skill: DnaSkill; points: number } | null;
  /** Which date `archetype`, `traits` and `division_rank` describe. */
  describes: DnaDate;
  archetype: DnaArchetype;
  traits: { key: DnaTraitKey; skill: DnaSkill; score: number; best_in_division: boolean; top_pct: number }[];
  division_rank: { fighters: number; skills: Record<DnaSkill, { rank: number; top_pct: number }> } | null;
  model_version: string;
  /** When this fighter's scores last changed. */
  updated_at: string | null;
}

export interface DnaSide {
  fighter: { id: number; slug: string; name: string };
  division: string | null;
  at: DnaDate;
  peak_years: DnaPeakYears;
  at_peak: boolean;
  scores: DnaScores;
}

/** `GET /v1/dna/compare` — two fighters skill by skill, each at the peak or today. */
export interface DnaComparison {
  a: DnaSide;
  b: DnaSide;
  skills: { skill: DnaSkill; a: number; b: number; edge: 'a' | 'b' | 'even'; by: number }[];
  /** How many of the 15 skills each side leads. */
  edges: { a: number; b: number; even: number };
}

/** One row of `GET /v1/dna/leaders`. */
export interface DnaLeader {
  rank: number;
  fighter: { id: number; slug: string; name: string };
  division: string | null;
  active: boolean;
  bouts: number;
  last_fight_year: number;
  archetype: DnaArchetype;
  now: number;
  peak: number;
  /** `peak` minus `now`. */
  drop: number;
  peak_years: DnaPeakYears;
}

/* ── fighter style profile (Hobby plans and up) ──────────────────────── */

/** The style a profile reads as. */
export type StyleName = 'striker' | 'clinch_fighter' | 'wrestler' | 'submission_grappler' | 'all_rounder';

/** The four style percentiles, 0–100. A score whose inputs are not published
 *  for the fighter's bouts is null, never zero. */
export interface StyleScores {
  striking: number | null;
  clinch: number | null;
  wrestling: number | null;
  submission: number | null;
}

/** `GET /v1/fighters/{slug}/style` — how a fighter fights, as population
 *  percentiles. UFCalendar's own calculation from per-bout statistics; it
 *  describes how a fighter has fought, not how good they are. */
export interface FighterStyle {
  fighter: { id: number; slug: string; name: string };
  sport: string;
  primary_style: StyleName;
  secondary_style: StyleName | null;
  scores: StyleScores;
  /** Trait percentiles (0–100): `volume`, `accuracy`, `power`,
   *  `striking_defense`, `takedown_defense`, `control`, `pace`, `finishing`,
   *  `durability`. */
  traits: Record<string, number | null>;
  /** The four scores against the fighter's own weight class; null when the
   *  division has fewer than 30 profiled fighters. */
  division: { weight_class: string; fighters: number; scores: StyleScores } | null;
  /** The raw career rates behind the percentiles: per-minute and
   *  per-15-minute rates, accuracies, shares (0–1). */
  metrics: Record<string, number | null>;
  /** What the profile rests on. */
  sample: {
    /** Professional bouts with statistics. */
    fights: number;
    /** Fight time behind the rates, in seconds. */
    seconds: number;
    first_fight_at?: string | null;
    last_fight_at?: string | null;
    /** Promotion slugs the bouts were fought in. */
    orgs?: string[];
    [k: string]: unknown;
  };
  /** The field the percentiles are ranked against. */
  population: { sport: string; fighters: number; min_fights: number; min_seconds: number; [k: string]: unknown } | null;
  formula_version: string;
  computed_at: string | null;
}

/* ── webhook deliveries ──────────────────────────────────────────────── */

/** The round-level kinds: pushed within seconds on UFC cards (Contender
 *  Series included), unofficial until the bout settles. */
export type LiveWebhookKind = 'event.started' | 'fight.started' | 'round.started' | 'round.ended' | 'fight.ended';

/** Every webhook event kind (Pro plans and up). */
export type WebhookKind =
  | 'event.announced'
  | 'event.completed'
  | 'fight.result'
  | 'card.changed'
  | 'odds.moved'
  | 'roster.changed'
  | LiveWebhookKind
  | 'fight.stats_ready';

/** The event a webhook body or a weigh-in row names. */
export interface WebhookEventRef {
  id: number;
  slug: string;
  title: string;
  org: string;
}

export interface WebhookCorner {
  id: number | null;
  name: string | null;
}

/** One corner's unofficial totals for one round, as the official in-fight
 *  log had them when the round ended. */
export interface LiveRoundTotals {
  knockdowns: number | null;
  sig_strikes_landed: number | null;
  sig_strikes_attempted: number | null;
  total_strikes_landed: number | null;
  total_strikes_attempted: number | null;
  takedowns_landed: number | null;
  takedowns_attempted: number | null;
  submission_attempts: number | null;
  reversals: number | null;
  control_time_sec: number | null;
}

/** The call as announced in the arena, before the official result is recorded. */
export interface LiveUnofficialResult {
  /** The winner's name; null when the call names nobody on this bout. */
  winner: string | null;
  winner_fighter_id: number | null;
  winner_corner: 'a' | 'b' | null;
  /** `ko_tko`, `submission` or `decision`, as announced. */
  method: string | null;
}

/** `data` of an `event.started` delivery: the first bell of the card. */
export interface EventStartedWebhook {
  event: WebhookEventRef;
  first_fight_id: number;
  /** When it happened in the arena. */
  occurred_at: string;
  unofficial: true;
}

/**
 * `data` of a `fight.started`, `round.started`, `round.ended` or
 * `fight.ended` delivery. Which optional fields are present depends on the
 * kind. Unofficial until the bout settles: the official verdict is always
 * the `fight.result` delivery, and the settled numbers are on
 * `/v1/fights/{id}`.
 */
export interface LiveWebhookEvent {
  fight_id: number;
  event: WebhookEventRef;
  fighter_a: WebhookCorner;
  fighter_b: WebhookCorner;
  /** `fight.started` only. */
  weight_class?: string | null;
  /** `round.started`, `round.ended`, `fight.ended`: the round it concerns
   *  (the last round fought, for `fight.ended`). */
  round?: number | null;
  scheduled_rounds?: number | null;
  /** `fight.started` and `round.started`. */
  round_length_sec?: number | null;
  /** `round.ended` / `fight.ended`: the round clock it ended at, `m:ss` elapsed. */
  time?: string | null;
  /** The same clock in seconds. */
  elapsed_sec?: number | null;
  /** `round.ended`: true when the round was stopped before the horn. */
  ended_early?: boolean;
  /** `round.ended`: the round's unofficial totals per corner; null when not
   *  available yet. */
  stats?: { a: LiveRoundTotals | null; b: LiveRoundTotals | null } | null;
  /** `fight.ended`: true when the last scheduled round ran to the horn. */
  went_the_distance?: boolean;
  /** `fight.ended`: null when no call was logged within four minutes of the
   *  end of the bout. */
  unofficial_result?: LiveUnofficialResult | null;
  /** When it happened in the arena. */
  occurred_at: string;
  unofficial: true;
}

/** `data` of a `fight.stats_ready` delivery: a settled bout's statistics
 *  have landed for both corners (every promotion with statistics). */
export interface FightStatsReadyWebhook {
  fight_id: number;
  event: WebhookEventRef;
  fighter_a: WebhookCorner;
  fighter_b: WebhookCorner;
  /** true when round-by-round lines landed too. */
  has_rounds: boolean;
  rounds: number;
  completed_at: string | null;
}

/** The JSON body POSTed to your endpoint. `id` is stable across retries:
 *  deduplicate on it. */
export interface WebhookDelivery<K extends WebhookKind = WebhookKind> {
  id: string;
  type: K;
  data: K extends 'event.started'
    ? EventStartedWebhook
    : K extends 'fight.started' | 'round.started' | 'round.ended' | 'fight.ended'
      ? LiveWebhookEvent
      : K extends 'fight.stats_ready'
        ? FightStatsReadyWebhook
        : Record<string, unknown>;
  sent_at: string;
}
