/**
 * The client is a thin shell over fetch, so the tests mock fetch and assert
 * on the REQUEST it built and on how it unwrapped the answer. No network.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { FightAPI, FightAPIError, LIVE_WEBHOOK_EVENTS, VERSION, WEBHOOK_EVENTS } from './index';
import type {
  FightTimeline,
  FighterDiscipline,
  FighterStyle,
  FighterWeighIn,
  FightWeighIn,
  LiveWebhookEvent,
  WebhookDelivery,
} from './index';

type Call = { url: URL; init: RequestInit & { headers: Record<string, string> } };

/** A fetch stub that records calls and replays the given responses in order. */
function stub(responses: { status?: number; body?: unknown; headers?: Record<string, string> }[]) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url, init: (init ?? {}) as Call['init'] });
    const r = responses[calls.length - 1] ?? responses[responses.length - 1]!;
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status ?? 200,
      headers: { 'content-type': 'application/json', ...(r.headers ?? {}) },
    });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const headersOf = (c: Call) => c.init.headers as Record<string, string>;

describe('request building', () => {
  it('sends the bearer key, JSON Accept and the versioned User-Agent', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [] } }]);
    const api = new FightAPI({ apiKey: 'ufcalendar_abc', fetch: fetchImpl });
    await api.champions();
    const c = calls[0]!;
    assert.equal(c.url.href, 'https://api.ufcalendar.com/v1/champions');
    assert.equal(headersOf(c).Authorization, 'Bearer ufcalendar_abc');
    assert.equal(headersOf(c).Accept, 'application/json');
    assert.equal(headersOf(c)['User-Agent'], `ufcalendar-typescript/${VERSION}`);
  });

  it('accepts a bare key string, like the docs samples do', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [] } }]);
    const api = new FightAPI('ufcalendar_xyz', { fetch: fetchImpl });
    await api.orgs();
    assert.equal(headersOf(calls[0]!).Authorization, 'Bearer ufcalendar_xyz');
  });

  it('drops undefined query parameters instead of sending "undefined"', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: { org: 'ufc' } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    await api.rankings('ufc', { date: undefined, board: 'official' });
    assert.equal(calls[0]!.url.search, '?board=official');
  });

  it('honours a custom base URL', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [] } }]);
    const api = new FightAPI({ apiKey: 'k', baseUrl: 'http://127.0.0.1:8787/v1/', fetch: fetchImpl });
    await api.orgs();
    assert.equal(calls[0]!.url.href, 'http://127.0.0.1:8787/v1/orgs');
  });

  it('builds the ICS feed URL without calling the network', () => {
    const { calls, fetchImpl } = stub([{ body: { data: [] } }]);
    const api = new FightAPI({ apiKey: 'ufcalendar_abc', fetch: fetchImpl });
    assert.equal(
      api.calendarIcsUrl('ufc'),
      'https://api.ufcalendar.com/v1/calendar/ufc.ics?key=ufcalendar_abc',
    );
    assert.equal(calls.length, 0);
  });

  it('refuses to build an ICS URL with no key', () => {
    // A `?key=` URL is pasted into a calendar app and fails there, hours
    // later, with nothing pointing back at this call.
    const { fetchImpl } = stub([{ body: { data: [] } }]);
    const api = new FightAPI({ fetch: fetchImpl });
    assert.throws(
      () => api.calendarIcsUrl('ufc'),
      (e: unknown) => e instanceof FightAPIError && e.code === 'no_api_key' && e.status === 401,
    );
  });
});

describe('envelope and metadata', () => {
  it('returns data and exposes meta + rate-limit headers', async () => {
    const { fetchImpl } = stub([
      {
        body: { data: { id: 812, slug: 'ufc-320' }, meta: { generated_at: 'now' } },
        headers: {
          'X-RateLimit-Limit': '30000',
          'X-RateLimit-Remaining': '29999',
          'X-RateLimit-Reset': '1790000000',
        },
      },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const ev = await api.event('ufc-320');
    assert.equal(ev.slug, 'ufc-320');
    assert.deepEqual(api.lastMeta, { generated_at: 'now' });
    assert.deepEqual(api.lastRateLimit, { limit: '30000', remaining: '29999', reset: '1790000000' });
  });

  it('getWithMeta hands back the whole envelope', async () => {
    const { fetchImpl } = stub([{ body: { data: [1, 2], meta: { pagination: { next_cursor: null, has_more: false } } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const env = await api.getWithMeta('orgs');
    assert.deepEqual(env.data, [1, 2]);
    assert.equal(env.meta?.pagination?.has_more, false);
  });
});

describe('pagination', () => {
  it('follows meta.pagination.next_cursor across pages', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ id: 1 }], meta: { pagination: { next_cursor: 'CUR2', has_more: true } } } },
      { body: { data: [{ id: 2 }], meta: { pagination: { next_cursor: null, has_more: false } } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const ids: unknown[] = [];
    for await (const row of api.events({ org: 'ufc' })) ids.push(row.id);
    assert.deepEqual(ids, [1, 2]);
    assert.equal(calls.length, 2);
    assert.equal(calls[0]!.url.searchParams.get('org'), 'ufc');
    assert.equal(calls[0]!.url.searchParams.get('cursor'), null);
    assert.equal(calls[1]!.url.searchParams.get('cursor'), 'CUR2');
  });

  it('never asks for a bigger page than the caller wants rows', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ id: 1 }, { id: 2 }, { id: 3 }], meta: { pagination: { next_cursor: null } } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    for await (const _row of api.events({ limit: 3 })) void _row;
    assert.equal(calls[0]!.url.searchParams.get('limit'), '3');
  });

  it('still pages at 100 when the caller sets no limit', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [], meta: { pagination: { next_cursor: null } } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    for await (const _row of api.events()) void _row;
    assert.equal(calls[0]!.url.searchParams.get('limit'), '100');
  });

  it('stops at the caller\'s limit without fetching another page', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ id: 1 }, { id: 2 }], meta: { pagination: { next_cursor: 'CUR2', has_more: true } } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const ids: unknown[] = [];
    for await (const row of api.fighters({ q: 'silva', limit: 1 })) ids.push(row.id);
    assert.deepEqual(ids, [1]);
    assert.equal(calls.length, 1);
  });
});

describe('errors', () => {
  it('raises FightAPIError carrying code, message and request id', async () => {
    const { fetchImpl } = stub([
      {
        status: 403,
        body: { error: { code: 'tier_required', message: 'Webhooks need Pro.', request_id: 'req_123' } },
      },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    await assert.rejects(
      () => api.webhookEndpoints(),
      (e: unknown) => {
        assert.ok(e instanceof FightAPIError);
        assert.equal(e.status, 403);
        assert.equal(e.code, 'tier_required');
        assert.equal(e.message.includes('Webhooks need Pro.'), true);
        assert.equal(e.requestId, 'req_123');
        return true;
      },
    );
  });

  it('falls back to the x-request-id header when the body is not JSON', async () => {
    const fetchImpl = (async () =>
      new Response('<html>502</html>', {
        status: 502,
        headers: { 'content-type': 'text/html', 'x-request-id': 'req_edge' },
      })) as unknown as typeof fetch;
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    await assert.rejects(
      () => api.orgs(),
      (e: unknown) => e instanceof FightAPIError && e.status === 502 && e.requestId === 'req_edge',
    );
  });

  it('refuses an authenticated call with no key, and says where to get one', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [] } }]);
    const api = new FightAPI({ fetch: fetchImpl });
    await assert.rejects(() => api.orgs(), /account\/api/);
    assert.equal(calls.length, 0);
  });
});

describe('plans()', () => {
  it('works with no key at all and sends no Authorization header', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: { currency: 'USD', plans: [] } } }]);
    const api = new FightAPI({ fetch: fetchImpl });
    const plans = await api.plans();
    assert.equal(plans.currency, 'USD');
    assert.equal(headersOf(calls[0]!).Authorization, undefined);
  });

  it('still sends the key when there is one (harmless, and it meters the same)', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: { currency: 'USD', plans: [] } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    await api.plans();
    assert.equal(headersOf(calls[0]!).Authorization, 'Bearer k');
  });
});

describe('timeout', () => {
  it('aborts the request after timeoutMs', async () => {
    const fetchImpl = ((_input: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      })) as unknown as typeof fetch;
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl, timeoutMs: 20 });
    // AbortSignal.timeout's timer is unref'd, so without a live handle the
    // event loop would drain before it ever fires.
    const keepAlive = setTimeout(() => {}, 1_000);
    try {
      await assert.rejects(
        () => api.orgs(),
        (e: unknown) => e instanceof FightAPIError && e.code === 'timeout',
      );
    } finally {
      clearTimeout(keepAlive);
    }
  });
});

describe('fighter() and rankings enrichments', () => {
  it('fighter() sends include as a comma list and types next/last fight + bonuses', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: {
      id: 2215, slug: 'charles-oliveira-3', next_fight: null,
      last_fight: { fight_id: 5696, source: 'native', result: 'win' },
      bonuses: { org: 'ufc', total: 6, counts: { fotn: 3, potn: 3, kotn: 0, sotn: 0 }, fights: [] },
    } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const f = await api.fighter('charles-oliveira-3', { include: ['bonuses'] });
    assert.equal(calls[0]!.url.pathname, '/v1/fighters/charles-oliveira-3');
    assert.equal(calls[0]!.url.search, '?include=bonuses');
    assert.equal(f.next_fight, null);
    assert.equal(f.last_fight?.fight_id, 5696);
    assert.equal(f.bonuses?.counts.fotn, 3);
  });

  it('fighter() without include sends no query string', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: { id: 1 } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    await api.fighter(1);
    assert.equal(calls[0]!.url.search, '');
  });

  it('rankings entries carry movement / is_new / country_code', async () => {
    const { fetchImpl } = stub([{ body: {
      data: { org: 'ufc', board: 'official', snapshot_date: '2016-11-07', divisions: [{ division: 'lightweight', entries: [
        { rank: 1, is_champion: false, fighter_id: 1257, fighter_slug: 'tony-ferguson', name: 'Tony Ferguson', nationality: 'United States', country_code: 'US', movement: 2, is_new: false },
      ] }] },
      meta: { previous_snapshot_date: '2016-10-12', next_snapshot_date: '2016-11-16' },
    } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const board = await api.rankings('ufc', { date: '2016-11-14' });
    const e = board.divisions[0]!.entries[0]!;
    assert.equal(e.movement, 2);
    assert.equal(e.is_new, false);
    assert.equal(e.country_code, 'US');
    assert.equal(api.lastMeta?.previous_snapshot_date, '2016-10-12');
  });
});

describe('power index, predictions, judges, events enrichments', () => {
  it('powerIndex() sends view/division/days/limit and types a movers row', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [
      { position: 1, fighter: { id: 152, slug: 'islam-makhachev', name: 'Islam Makhachev', nationality: 'Russia' },
        rating: 1874, start_rating: 1831, delta: 43, fights_in_window: 2, division: 'welterweight' },
    ], meta: { org: 'ufc', view: 'movers', division: 'welterweight', days: 730 } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const rows = await api.powerIndex('ufc', { view: 'movers', division: 'welterweight', days: 730, limit: 5 });
    assert.equal(calls[0]!.url.pathname, '/v1/power-index/ufc');
    assert.equal(calls[0]!.url.search, '?view=movers&division=welterweight&days=730&limit=5');
    const r = rows[0]!;
    assert.ok('delta' in r);
    if ('delta' in r) assert.equal(r.delta, 43);
    assert.equal(r.division, 'welterweight');
  });

  it('powerIndex() with no options sends no query string', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [] } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    await api.powerIndex();
    assert.equal(calls[0]!.url.search, '');
  });

  it('predictionsUpcoming() narrows by event', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [], meta: { event: { id: 8, slug: 'ufc-320', title: 'UFC 320', status: 'scheduled' } } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    await api.predictionsUpcoming({ event: 'ufc-320' });
    assert.equal(calls[0]!.url.search, '?event=ufc-320');
  });

  it('findFights() maps its filters to snake_case query params', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [
      { id: 185, is_title: true, event: { id: 8, slug: 'ufc-2026-06-14', title: 'UFC Freedom 250', org: 'ufc', starts_at: '2026-06-15T00:00:00.000Z' } },
    ], meta: { pagination: { next_cursor: null, has_more: false } } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const out = [];
    for await (const f of api.findFights({ org: 'ufc', titleOnly: true, method: 'ko', winner: 100, mainEventsOnly: false, limit: 5 })) out.push(f);
    assert.equal(calls[0]!.url.pathname, '/v1/fights/search');
    const q = calls[0]!.url.searchParams;
    assert.equal(q.get('title_only'), 'true');
    assert.equal(q.get('main_events_only'), 'false');
    assert.equal(q.get('method'), 'ko');
    assert.equal(q.get('winner'), '100');
    assert.equal(q.get('limit'), '5');
    assert.equal(q.has('titleOnly'), false);
    assert.equal(out[0]!.event.slug, 'ufc-2026-06-14');
  });

  it('eventWatch() passes country and returns the grid', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: { series: 'dwcs', countries: [{ country: 'WORLD', providers: [] }] } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const w = await api.eventWatch('ufc-dwcs-79-2025-08-26', { country: 'GB' });
    assert.equal(calls[0]!.url.pathname, '/v1/events/ufc-dwcs-79-2025-08-26/watch');
    assert.equal(calls[0]!.url.searchParams.get('country'), 'GB');
    assert.equal(w.series, 'dwcs');
  });

  it('broadcastRights() passes series', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [] } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    await api.broadcastRights('ufc', { series: 'rtufc' });
    assert.equal(calls[0]!.url.pathname, '/v1/broadcast-rights/ufc');
    assert.equal(calls[0]!.url.searchParams.get('series'), 'rtufc');
  });

  it('venues() and venueEvents() page their lists', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ id: 5, name: 'T-Mobile Arena' }], meta: { pagination: { next_cursor: null, has_more: false } } } },
      { body: { data: [{ id: 71, slug: 'ufc-326' }], meta: { pagination: { next_cursor: null, has_more: false } } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const venues = [];
    for await (const v of api.venues({ q: 'T-Mobile', limit: 3 })) venues.push(v);
    assert.equal(calls[0]!.url.pathname, '/v1/venues');
    assert.equal(calls[0]!.url.searchParams.get('q'), 'T-Mobile');
    assert.equal(calls[0]!.url.searchParams.get('limit'), '3');
    const events = [];
    for await (const e of api.venueEvents(5, { status: 'completed' })) events.push(e);
    assert.equal(calls[1]!.url.pathname, '/v1/venues/5/events');
    assert.equal(calls[1]!.url.searchParams.get('status'), 'completed');
    assert.equal(venues[0]!.id, 5);
    assert.equal(events[0]!.id, 71);
  });

  it('splitDecisions() pages the splits list', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [
      { id: 184, decision_type: 'split', dissenting_judges: [{ judge_id: 35 }] },
    ], meta: { pagination: { next_cursor: null, has_more: false } } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const rows = [];
    for await (const r of api.splitDecisions({ org: 'ufc', from: '2020-01-01' })) rows.push(r);
    assert.equal(calls[0]!.url.pathname, '/v1/scorecards/splits');
    assert.equal(calls[0]!.url.searchParams.get('from'), '2020-01-01');
    assert.equal(rows[0]!.dissenting_judges[0]!.judge_id, 35);
  });

  it('referees(), referee() and refereeFights() hit the referee routes', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ slug: 'herb-dean', bouts: 1383 }], meta: { pagination: { next_cursor: null, has_more: false } } } },
      { body: { data: { slug: 'herb-dean', bouts: 1383 }, meta: {} } },
      { body: { data: [{ id: 93271, event: { id: 3527 } }], meta: { pagination: { next_cursor: null, has_more: false } } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const rows = [];
    for await (const r of api.referees({ org: 'ufc' })) rows.push(r);
    assert.equal(calls[0]!.url.pathname, '/v1/referees');
    assert.equal(calls[0]!.url.searchParams.get('org'), 'ufc');
    assert.equal(rows[0]!.slug, 'herb-dean');
    assert.equal((await api.referee('herb-dean')).bouts, 1383);
    assert.equal(calls[1]!.url.pathname, '/v1/referees/herb-dean');
    const bouts = [];
    for await (const b of api.refereeFights('herb-dean')) bouts.push(b);
    assert.equal(calls[2]!.url.pathname, '/v1/referees/herb-dean/fights');
    assert.equal(bouts[0]!.id, 93271);
  });

  it('coverage() passes org; fightStats() types fantasy and exposes meta.quality', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ org: 'bkfc', last_result_at: null, totals: {}, years: [] }], meta: { org: 'bkfc' } } },
      { body: { data: [{ corner: 'a', fantasy: { points: 106.93, complete: true } }], meta: { fight_id: 60381, quality: { rounds_sum_matches_totals: true } } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const cov = await api.coverage({ org: 'bkfc' });
    assert.equal(calls[0]!.url.pathname, '/v1/coverage');
    assert.equal(calls[0]!.url.searchParams.get('org'), 'bkfc');
    assert.equal(cov[0]!.org, 'bkfc');
    const lines = await api.fightStats(60381);
    assert.equal(lines[0]!.fantasy.points, 106.93);
    assert.equal((api.lastMeta?.quality as { rounds_sum_matches_totals: boolean }).rounds_sum_matches_totals, true);
  });

  it('leaderboard() sends org + metric and filters', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [
      { rank: 1, value: 28, value_secondary: null, sample_n: 46, fighter: { id: 17, slug: 'jim-miller', name: 'Jim Miller', nationality: null }, division: null, round_number: null, fight: null, event: null, display_rank: 1, tied: false },
    ], meta: { metric: { slug: 'wins', unit: 'count' } } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const rows = await api.leaderboard('ufc', 'wins', { population: 'active', limit: 5 });
    assert.equal(calls[0]!.url.pathname, '/v1/stats/leaders');
    assert.equal(calls[0]!.url.searchParams.get('org'), 'ufc');
    assert.equal(calls[0]!.url.searchParams.get('metric'), 'wins');
    assert.equal(calls[0]!.url.searchParams.get('population'), 'active');
    assert.equal(rows[0]!.fighter!.slug, 'jim-miller');
  });

  it('recordBook() and orgDivision() hit their routes', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ category: 'records', boards: [] }] } },
      { body: { data: { org: 'ufc', division: { slug: 'womens-strawweight', name: "Women's Strawweight", weight_limit_lbs: 115 }, rankings: null, upcoming: [], recent: [], roster: [] } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const book = await api.recordBook('ufc', { scope: 'single_fight', top: 3 });
    assert.equal(calls[0]!.url.pathname, '/v1/stats/record-book');
    assert.equal(calls[0]!.url.searchParams.get('top'), '3');
    assert.equal(book[0]!.category, 'records');
    const div = await api.orgDivision('ufc', 'womens-strawweight');
    assert.equal(calls[1]!.url.pathname, '/v1/orgs/ufc/divisions/womens-strawweight');
    assert.equal(div.division.weight_limit_lbs, 115);
  });

  it('compare() sends a and b', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: {
      a: { id: 152, slug: 'islam-makhachev', name: 'Islam Makhachev', age: 34 },
      b: { id: 493, slug: 'charles-oliveira', name: 'Charles Oliveira', age: 36 },
      win_streak: { a: 16, b: 1 }, head_to_head: [], common_opponents: [], booked_bout: null, prediction: null,
      power_index: { a: null, b: null, win_probability_a: null },
    } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const cmp = await api.compare('islam-makhachev', 'charles-oliveira');
    assert.equal(calls[0]!.url.pathname, '/v1/compare');
    assert.equal(calls[0]!.url.searchParams.get('a'), 'islam-makhachev');
    assert.equal(calls[0]!.url.searchParams.get('b'), 'charles-oliveira');
    assert.equal(cmp.win_streak.a, 16);
  });

  it('eventStorylines() and yearStats() hit their routes', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: { summary: { title_fights: 2, ranked_fighters: 11, champions: 2, closest_bout: null }, fights: [], card: {} } } },
      { body: { data: { year: 2025, orgs_scope: ['ufc'], events_completed: 47 } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const st = await api.eventStorylines('ufc-322-2025-11-15');
    assert.equal(calls[0]!.url.pathname, '/v1/events/ufc-322-2025-11-15/storylines');
    assert.equal(st.summary.title_fights, 2);
    const yr = await api.yearStats(2025, { org: 'ufc' });
    assert.equal(calls[1]!.url.pathname, '/v1/stats/years/2025');
    assert.equal(calls[1]!.url.searchParams.get('org'), 'ufc');
    assert.deepEqual(yr.orgs_scope, ['ufc']);
  });

  it('eventPickem() and fighter(include credentials) hit their routes', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: { event: { id: 16, slug: 'ufc-322-2025-11-15', title: 'UFC 322', org: 'ufc', starts_at: null, status: 'completed' },
        fights: [{ fight_id: 591, fighter_a: null, fighter_b: null, picks_a: 3, picks_b: 1, total: 4, pct_a: 75 }] } } },
      { body: { data: { id: 152, slug: 'islam-makhachev', name: 'Islam Makhachev',
        credentials: { credentials: [], affiliations: [{ kind: 'gym', name: 'AKA', role: null, status: 'current', is_primary: true,
          location: null, gym: null, discipline: null, relationship: null, as_of: null, period: null, note: null,
          sources: ['https://x'], confidence: 'reported' }] } } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const pk = await api.eventPickem('ufc-322-2025-11-15');
    assert.equal(calls[0]!.url.pathname, '/v1/events/ufc-322-2025-11-15/pickem');
    assert.equal(pk.fights[0]!.pct_a, 75);
    const f = await api.fighter('islam-makhachev', { include: ['bonuses', 'credentials'] });
    assert.equal(calls[1]!.url.searchParams.get('include'), 'bonuses,credentials');
    assert.equal(f.credentials?.affiliations[0]!.confidence, 'reported');
  });

  it('articles() pages the archive and article() reads one', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ slug: 'a' }], meta: { pagination: { next_cursor: 'C2', has_more: true } } } },
      { body: { data: [{ slug: 'b' }], meta: { pagination: { next_cursor: null, has_more: false } } } },
      { body: { data: { slug: 'a', body_md: '# A', locale: 'es', served_locale: 'en' } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const rows = [];
    for await (const r of api.articles({ q: 'title fight', locale: 'es' })) rows.push(r.slug);
    assert.deepEqual(rows, ['a', 'b']);
    assert.equal(calls[0]!.url.pathname, '/v1/articles');
    assert.equal(calls[0]!.url.searchParams.get('q'), 'title fight');
    assert.equal(calls[0]!.url.searchParams.get('locale'), 'es');
    assert.equal(calls[1]!.url.searchParams.get('cursor'), 'C2');
    const art = await api.article('a', { locale: 'es' });
    assert.equal(calls[2]!.url.pathname, '/v1/articles/a');
    assert.equal(calls[2]!.url.searchParams.get('locale'), 'es');
    assert.equal(art.served_locale, 'en');
  });

  it('matchmaker() and whosNext() hit their routes', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ key: '1-2', division: 'lightweight', a: null, b: null, score: 91, win_probability_a: 0.61, tags: [{ kind: 'title' }] }],
        meta: { org: 'ufc', division: 'lightweight', divisions: ['lightweight'] } } },
      { body: { data: { subject: { slug: 'islam-makhachev' }, org: 'ufc', division: 'welterweight',
        suggestions: [{ opponent: { slug: 'x' }, win_probability_subject: 0.62, score: 88, tags: [] }], booked_next: null, rankings_date: null } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const board = await api.matchmaker('ufc', { division: 'lightweight', limit: 5 });
    assert.equal(calls[0]!.url.pathname, '/v1/matchmaker/ufc');
    assert.equal(calls[0]!.url.searchParams.get('division'), 'lightweight');
    assert.equal(calls[0]!.url.searchParams.get('limit'), '5');
    assert.equal(board[0]!.score, 91);
    const nxt = await api.whosNext('islam-makhachev');
    assert.equal(calls[1]!.url.pathname, '/v1/matchmaker/next/islam-makhachev');
    assert.equal(nxt.suggestions[0]!.score, 88);
  });

  it('fighters({ rosterStatus }) maps to roster_status; roster() and rosterMoves() page', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ id: 346, roster: [{ org: 'ufc', status: 'off_roster', since: null, checked_at: null }] }], meta: { pagination: { next_cursor: null, has_more: false } } } },
      { body: { data: [{ fighter: { id: 1 } }], meta: { pagination: { next_cursor: 'C2', has_more: true } } } },
      { body: { data: [{ fighter: { id: 2 } }], meta: { pagination: { next_cursor: null, has_more: false } } } },
      { body: { data: [{ id: 14, kind: 'left' }], meta: { pagination: { next_cursor: null, has_more: false } } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const statuses: string[] = [];
    for await (const f of api.fighters({ org: 'ufc', rosterStatus: 'off_roster' })) statuses.push(f.roster[0]!.status);
    assert.deepEqual(statuses, ['off_roster']);
    assert.equal(calls[0]!.url.searchParams.get('roster_status'), 'off_roster');
    assert.equal(calls[0]!.url.searchParams.get('org'), 'ufc');
    const ids: number[] = [];
    for await (const r of api.roster('ufc', { division: 'featherweight' })) ids.push(r.fighter.id);
    assert.deepEqual(ids, [1, 2]);
    assert.equal(calls[1]!.url.pathname, '/v1/rosters/ufc');
    assert.equal(calls[1]!.url.searchParams.get('division'), 'featherweight');
    assert.equal(calls[2]!.url.searchParams.get('cursor'), 'C2');
    const kinds: string[] = [];
    for await (const m of api.rosterMoves('ufc', { kind: 'left', since: '2026-11-01' })) kinds.push(m.kind);
    assert.deepEqual(kinds, ['left']);
    assert.equal(calls[3]!.url.pathname, '/v1/rosters/ufc/moves');
    assert.equal(calls[3]!.url.searchParams.get('since'), '2026-11-01');
  });

  it('changes() pages the cross-event feed', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ id: 9, kind: 'fight-added' }], meta: { pagination: { next_cursor: 'C2', has_more: true } } } },
      { body: { data: [{ id: 8, kind: 'time-changed' }], meta: { pagination: { next_cursor: null, has_more: false } } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const ids: number[] = [];
    for await (const c of api.changes({ org: 'ufc', kind: 'fight-added' })) ids.push(c.id);
    assert.deepEqual(ids, [9, 8]);
    assert.equal(calls[0]!.url.pathname, '/v1/changes');
    assert.equal(calls[0]!.url.searchParams.get('kind'), 'fight-added');
    assert.equal(calls[1]!.url.searchParams.get('cursor'), 'C2');
  });

  it('events() maps isTitleCard / isPpv / include to snake_case query params', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: [
      { id: 8, slug: 'ufc-2026-06-14', headline: { fight_id: 185, fighter_a: { id: 99, slug: 'ilia-topuria', name: 'Ilia Topuria' }, fighter_b: null,
        weight_class: 'Lightweight', is_title: true, winner_fighter_id: 100, method: 'KO/TKO', round: 4, time: '5:00' } },
    ], meta: { pagination: { next_cursor: null, has_more: false } } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const out = [];
    for await (const e of api.events({ org: 'ufc', isTitleCard: true, isPpv: false, include: ['headline'] })) out.push(e);
    const q = calls[0]!.url.searchParams;
    assert.equal(q.get('is_title_card'), 'true');
    assert.equal(q.get('is_ppv'), 'false');
    assert.equal(q.get('include'), 'headline');
    assert.equal(q.has('isTitleCard'), false);
    assert.equal(out[0]!.headline?.fight_id, 185);
  });

  it('event() sends include=eta and types Fight.eta', async () => {
    const { calls, fetchImpl } = stub([{ body: { data: { id: 8, slug: 'ufc-320', card: [{ id: 1, eta: '2026-10-05T02:00:00.000Z' }] } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const e = await api.event('ufc-320', { include: ['eta'] });
    assert.equal(calls[0]!.url.search, '?include=eta');
    assert.equal(e.card[0]!.eta, '2026-10-05T02:00:00.000Z');
  });

  it('judgeScorecards() rows carry lone_dissent / split / colleagues', async () => {
    const { fetchImpl } = stub([{ body: { data: [
      { fight_id: 83379, lone_dissent: false, split: true, card: null,
        colleagues: [{ judge_id: 34, judge_name: 'Clemens Werner', total_a: 29, total_b: 28, winner_fighter_id: 213, is_draw: false }] },
    ], meta: { pagination: { next_cursor: null, has_more: false } } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const rows = [];
    for await (const r of api.judgeScorecards(36)) rows.push(r);
    assert.equal(rows[0]!.split, true);
    assert.equal(rows[0]!.colleagues[0]!.judge_id, 34);
  });
});

describe('consensus odds', () => {
  const PAIR = {
    a: { american: 131, decimal: 2.31, implied_probability: 0.4329 },
    b: { american: -152, decimal: 1.658, implied_probability: 0.6032 },
    favourite: 'b',
    fair_probability_a: 0.4178,
    sources: 24,
    recorded_at: '2026-08-29T10:50:34.350Z',
  };

  it('fightOdds / eventOdds hit the odds routes and unwrap data', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: { fight_id: 83379, consensus: PAIR, opening: PAIR, closing: PAIR, movement: { delta_points_a: 9.28, direction: 'a', since: '2026-08-18T22:50:43.418Z' }, points: 57, updated_at: PAIR.recorded_at }, meta: { history: '/v1/fights/83379/odds/history' } } },
      { body: { data: { event: { id: 782, slug: 'ufc-2025-11-15' }, fights: [] }, meta: { priced: 0, unpriced: 0 } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const o = await api.fightOdds(83379);
    assert.equal(calls[0]!.url.pathname, '/v1/fights/83379/odds');
    assert.equal(o.consensus?.sources, 24);
    assert.equal(o.movement?.direction, 'a');
    assert.equal(api.lastMeta?.history, '/v1/fights/83379/odds/history');
    const e = await api.eventOdds('ufc-322-2025-11-15');
    assert.equal(calls[1]!.url.pathname, '/v1/events/ufc-322-2025-11-15/odds');
    assert.deepEqual(e.fights, []);
  });

  it('include: [odds] on fight() and event()', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: { id: 83379, odds: PAIR } } },
      { body: { data: { id: 83379 } } },
      { body: { data: { slug: 'x', card: [] } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const f = await api.fight(83379, { include: ['odds'] });
    assert.equal(calls[0]!.url.search, '?include=odds');
    assert.equal(f.odds?.favourite, 'b');
    await api.fight(83379);
    assert.equal(calls[1]!.url.search, '');
    await api.event('x', { include: ['eta', 'odds'] });
    assert.equal(calls[2]!.url.searchParams.get('include'), 'eta,odds');
  });

  it('fightOddsHistory pages oldest first with from/to', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ id: 1, ...PAIR }], meta: { pagination: { next_cursor: 'C2', has_more: true } } } },
      { body: { data: [{ id: 2, ...PAIR }], meta: { pagination: { next_cursor: null, has_more: false } } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const ids: number[] = [];
    for await (const p of api.fightOddsHistory(83379, { from: '2026-08-01', to: '2026-08-31' })) ids.push(p.id);
    assert.deepEqual(ids, [1, 2]);
    assert.equal(calls[0]!.url.pathname, '/v1/fights/83379/odds/history');
    assert.equal(calls[0]!.url.searchParams.get('from'), '2026-08-01');
    assert.equal(calls[0]!.url.searchParams.get('to'), '2026-08-31');
    assert.equal(calls[1]!.url.searchParams.get('cursor'), 'C2');
  });

  it('fightOddsHistory below Pro throws tier_required', async () => {
    const { fetchImpl } = stub([{ status: 403, body: { error: { code: 'tier_required', message: 'Odds history needs a Pro plan or higher.', request_id: 'r1' } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    await assert.rejects(async () => {
      for await (const _ of api.fightOddsHistory(83379)) void _;
    }, (e: unknown) => e instanceof FightAPIError && e.code === 'tier_required' && e.status === 403);
  });
});

describe('in-fight log and position stats (Pro and up)', () => {
  it('fightTimeline / fightPositions hit the fight routes and keep meta', async () => {
    const timeline = {
      round_seconds: 300,
      actions: [],
      // The real stoppages of fight 59652 (UFC 286): a `generic` pause that is
      // no foul, a logged low blow, and a `generic` pause the commission's
      // point deduction confirms as a fence grab.
      stoppages: [
        { round: 1, elapsed_sec: 246, at: '2023-03-18T23:35:58.000Z', resumed_at: '2023-03-18T23:36:11.000Z', duration_sec: 13, reason: 'generic', is_foul: false, foul: null, foul_basis: null, committed_by: null, points_deducted: 0, ended_bout: false },
        { round: 2, elapsed_sec: 54, at: '2023-03-18T23:39:06.000Z', resumed_at: '2023-03-18T23:39:19.000Z', duration_sec: 13, reason: 'low_blow', is_foul: true, foul: 'low_blow', foul_basis: 'log', committed_by: { fighter_id: 401, corner: 'a' }, points_deducted: 0, ended_bout: false },
        { round: 3, elapsed_sec: 90, at: '2023-03-18T23:46:06.000Z', resumed_at: '2023-03-18T23:46:54.000Z', duration_sec: 48, reason: 'generic', is_foul: true, foul: 'fence', foul_basis: 'deduction', committed_by: { fighter_id: 401, corner: 'a' }, points_deducted: 1, ended_bout: false },
        { round: 3, elapsed_sec: 175, at: '2023-03-18T23:48:19.000Z', resumed_at: '2023-03-18T23:48:42.000Z', duration_sec: 23, reason: 'low_blow', is_foul: true, foul: 'low_blow', foul_basis: 'log', committed_by: { fighter_id: 401, corner: 'a' }, points_deducted: 0, ended_bout: false },
      ],
      incidents: [
        { foul: 'low_blow', basis: 'log', committed_by: { fighter_id: 401, corner: 'a' }, round: 2, elapsed_sec: 54, stoppage_sec: 13, points_deducted: 0, ended_bout: false },
        { foul: 'fence', basis: 'deduction', committed_by: { fighter_id: 401, corner: 'a' }, round: 3, elapsed_sec: 90, stoppage_sec: 48, points_deducted: 1, ended_bout: false },
        { foul: 'low_blow', basis: 'log', committed_by: { fighter_id: 401, corner: 'a' }, round: 3, elapsed_sec: 175, stoppage_sec: 23, points_deducted: 0, ended_bout: false },
      ],
      fouls: {
        a: { fighter_id: 401, eye_pokes: 0, low_blows: 2, other: 1, total: 3, points_deducted: 1, stoppage_sec: 84 },
        b: { fighter_id: 1204, eye_pokes: 0, low_blows: 0, other: 0, total: 0, points_deducted: 0, stoppage_sec: 0 },
      },
    } satisfies FightTimeline;
    const { calls, fetchImpl } = stub([
      { body: { data: timeline, meta: { fight_id: 59652, source: 'ufc-official', has_stoppage_reasons: true } } },
      { body: { data: { totals: [], rounds: [] }, meta: { fight_id: 59652, source: 'ufc-official', official: null, note: 'n' } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const log = await api.fightTimeline(59652);
    assert.equal(calls[0]!.url.pathname, '/v1/fights/59652/timeline');
    assert.equal(log.fouls.a.low_blows, 2);
    assert.equal(log.fouls.a.other, 1);
    assert.equal(log.fouls.a.total, 3);
    assert.equal(log.fouls.a.points_deducted, 1);
    // A `generic` stoppage is a foul only when a record confirms it.
    assert.equal(log.stoppages[0]!.is_foul, false);
    assert.equal(log.stoppages[0]!.foul, null);
    assert.equal(log.stoppages[1]!.committed_by?.fighter_id, 401);
    const fence = log.stoppages[2]!;
    assert.equal(fence.reason, 'generic');
    assert.equal(fence.is_foul, true);
    assert.equal(fence.foul, 'fence');
    assert.equal(fence.foul_basis, 'deduction');
    assert.equal(fence.points_deducted, 1);
    assert.equal(fence.ended_bout, false);
    assert.deepEqual(log.incidents.map((i) => [i.foul, i.basis]), [['low_blow', 'log'], ['fence', 'deduction'], ['low_blow', 'log']]);
    assert.equal(api.lastMeta?.has_stoppage_reasons, true);
    const pos = await api.fightPositions(59652);
    assert.equal(calls[1]!.url.pathname, '/v1/fights/59652/positions');
    assert.deepEqual(pos, { totals: [], rounds: [] });
    assert.equal(api.lastMeta?.official, null);
  });

  it('fighterDiscipline / fighterPositions hit the fighter routes; null data stays null', async () => {
    const { calls, fetchImpl } = stub([
      {
        body: {
          data: {
            tracked_fights: 10, cage_seconds: 11549,
            committed: { total: 7, eye_pokes: 3, low_blows: 3, other: 1 },
            drawn: { total: 0, eye_pokes: 0, low_blows: 0, other: 0 },
            points_deducted: 1, stoppage_sec: 166, fouls_per_15: 0.546,
            incidents: [
              { fight_id: 59652, date: '2023-03-18', event: { slug: 'ufc-286-2023-03-18', title: 'UFC 286: Edwards vs Usman 3' }, opponent: { slug: 'kamaru-usman', name: 'Kamaru Usman' }, role: 'committed', reason: 'fence', basis: 'deduction', round: 3, elapsed_sec: 90, stoppage_sec: 48, points_deducted: 1, ended_bout: false },
              { fight_id: 66235, date: '2021-03-13', event: { slug: 'ufc-fight-night-2021-03-13', title: 'UFC Fight Night: Edwards vs Muhammad' }, opponent: { slug: 'belal-muhammad', name: 'Belal Muhammad' }, role: 'committed', reason: 'eye_poke', basis: 'log', round: 2, elapsed_sec: 19, stoppage_sec: null, points_deducted: 0, ended_bout: true },
            ],
          } satisfies FighterDiscipline,
          meta: { fighter_id: 401, source: 'ufc-official', coverage_since: '2018-12-08' },
        },
      },
      { body: { data: null, meta: { fighter_id: 401, source: 'ufc-official', note: 'Fewer than 3 bouts with tracked positions.' } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const d = await api.fighterDiscipline('leon-edwards');
    assert.equal(calls[0]!.url.pathname, '/v1/fighters/leon-edwards/discipline');
    assert.equal(d?.committed.total, 7);
    assert.equal(d?.committed.other, 1);
    assert.equal(d?.points_deducted, 1);
    assert.deepEqual(d?.incidents.map((i) => [i.reason, i.basis, i.points_deducted, i.ended_bout]), [
      ['fence', 'deduction', 1, false],
      ['eye_poke', 'log', 0, true],
    ]);
    assert.equal(api.lastMeta?.coverage_since, '2018-12-08');
    assert.equal(await api.fighterPositions('leon-edwards'), null);
    assert.equal(calls[1]!.url.pathname, '/v1/fighters/leon-edwards/positions');
    assert.match(String(api.lastMeta?.note), /Fewer than 3/);
  });

  it('below Pro every one of the four throws tier_required', async () => {
    const refusal = { status: 403, body: { error: { code: 'tier_required', message: 'Fight logs, discipline and position stats need a Pro plan or higher.', request_id: 'r1' } } };
    const isTier = (e: unknown) => e instanceof FightAPIError && e.code === 'tier_required' && e.status === 403;
    const api = new FightAPI({ apiKey: 'k', fetch: stub([refusal]).fetchImpl });
    await assert.rejects(() => api.fightTimeline(59652), isTier);
    await assert.rejects(() => api.fightPositions(59652), isTier);
    await assert.rejects(() => api.fighterDiscipline('leon-edwards'), isTier);
    await assert.rejects(() => api.fighterPositions('leon-edwards'), isTier);
  });
});

describe('official weigh-ins and style profiles (Hobby and up)', () => {
  const bout = {
    fight_id: 23411, ordering: 6, card_section: 'prelims', weight_class: 'Welterweight', is_title: false, status: 'completed', catchweight_lbs: null,
    fighters: [
      { corner: 'a', fighter: { id: 1722, slug: 'johny-hendricks', name: 'Johny Hendricks' }, weight_lbs: 173.5, limit_lbs: 170, allowance_lbs: 1, missed_weight: true, over_by_lbs: 2.5 },
      { corner: 'b', fighter: { id: 1404, slug: 'neil-magny', name: 'Neil Magny' }, weight_lbs: 171, limit_lbs: 170, allowance_lbs: 1, missed_weight: false, over_by_lbs: 0 },
    ],
  } satisfies FightWeighIn;
  const event = { id: 557, slug: 'ufc-207-2016-12-30', title: 'UFC 207: Nunes vs. Rousey', org: 'ufc' };

  it('eventWeighIns / fightWeighIns / fighterWeighIns hit their routes; totals ride on lastMeta; null data stays null', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [bout], meta: { event: { ...event, starts_at: '2016-12-31T00:30:00.000Z' }, weighed: 20, missed: 2, note: 'Official weigh-in weights.' } } },
      { body: { data: bout, meta: { event, note: 'Official weigh-in weights.' } } },
      // No weight on record for the bout: data is null and the note says why.
      { body: { data: null, meta: { event, note: 'No weigh-in on record for this bout yet. Weights appear once the promotion publishes them, which can be as late as the day of the card.' } } },
      {
        body: {
          data: [{
            fight_id: 23411, date: '2016-12-31', event, weight_class: 'Welterweight', is_title: false, status: 'completed', corner: 'a',
            weight_lbs: 173.5, limit_lbs: 170, allowance_lbs: 1, missed_weight: true, over_by_lbs: 2.5,
            opponent: { id: 1404, slug: 'neil-magny', name: 'Neil Magny', weight_lbs: 171, missed_weight: false },
          }] satisfies FighterWeighIn[],
          meta: { fighter_id: 1722, weigh_ins: 18, missed: 3, heaviest_lbs: 186, lightest_lbs: 169.5, note: 'Official weigh-in weights.' },
        },
      },
      { body: { data: [], meta: { fighter_id: 9, weigh_ins: 0, missed: 0, heaviest_lbs: null, lightest_lbs: null, note: 'No weigh-ins on record for this fighter.' } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });

    const card = await api.eventWeighIns('ufc-207-2016-12-30');
    assert.equal(calls[0]!.init.method ?? 'GET', 'GET');
    assert.equal(calls[0]!.url.pathname, '/v1/events/ufc-207-2016-12-30/weigh-ins');
    assert.equal(calls[0]!.url.search, '');
    const missed = card.flatMap((b) => b.fighters).filter((f) => f.missed_weight).map((f) => f.fighter.slug);
    assert.deepEqual(missed, ['johny-hendricks']);
    assert.equal(card[0]!.fighters[0]!.over_by_lbs, 2.5);
    assert.deepEqual([api.lastMeta?.weighed, api.lastMeta?.missed], [20, 2]);

    const one = await api.fightWeighIns(23411);
    assert.equal(calls[1]!.url.pathname, '/v1/fights/23411/weigh-ins');
    assert.deepEqual(one?.fighters.map((f) => f.weight_lbs), [173.5, 171]);

    assert.equal(await api.fightWeighIns(99999), null);
    assert.equal(calls[2]!.url.pathname, '/v1/fights/99999/weigh-ins');
    assert.match(String(api.lastMeta?.note), /No weigh-in on record/);

    const history = await api.fighterWeighIns('johny-hendricks');
    assert.equal(calls[3]!.url.pathname, '/v1/fighters/johny-hendricks/weigh-ins');
    assert.equal(history[0]!.missed_weight, true);
    assert.equal(history[0]!.opponent.weight_lbs, 171);
    assert.deepEqual([api.lastMeta?.weigh_ins, api.lastMeta?.missed, api.lastMeta?.heaviest_lbs, api.lastMeta?.lightest_lbs], [18, 3, 186, 169.5]);

    assert.deepEqual(await api.fighterWeighIns('nobody-weighed'), []);
    assert.equal(api.lastMeta?.heaviest_lbs, null);
  });

  it('fighterStyle hits the fighter route; a fighter under the sample floor resolves null', async () => {
    const profile = {
      fighter: { id: 397, slug: 'islam-makhachev', name: 'Islam Makhachev' },
      sport: 'mma', primary_style: 'wrestler', secondary_style: 'submission_grappler',
      scores: { striking: 61.3, clinch: 58.2, wrestling: 97.8, submission: 93.1 },
      traits: { volume: 22.4, accuracy: 96.1, power: 41.7, striking_defense: 88.5, takedown_defense: 93.2, control: 98.4, pace: 30.1, finishing: 71.6, durability: 84.9 },
      division: { weight_class: 'Lightweight', fighters: 312, scores: { striking: 60.2, clinch: 57.4, wrestling: 98.1, submission: 92.6 } },
      metrics: { sig_strikes_landed_per_min: 2.46, takedowns_per_15: 3.17, control_share: 0.45 },
      sample: { fights: 17, seconds: 12930, first_fight_at: '2015-05-23T00:00:00.000Z', last_fight_at: '2025-11-16T03:00:00.000Z', orgs: ['ufc'] },
      population: { sport: 'mma', fighters: 4321, min_fights: 3, min_seconds: 900 },
      formula_version: '1', computed_at: '2026-12-06T05:40:00.000Z',
    } satisfies FighterStyle;
    const { calls, fetchImpl } = stub([
      { body: { data: profile, meta: { fighter_id: 397, note: 'UFCalendar style profile: percentiles (0-100).' } } },
      { body: { data: null, meta: { fighter_id: 12, note: 'No style profile: it needs at least 3 professional bouts with statistics and 15 minutes of fight time.' } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const style = await api.fighterStyle('islam-makhachev');
    assert.equal(calls[0]!.url.pathname, '/v1/fighters/islam-makhachev/style');
    assert.equal(calls[0]!.url.search, '');
    assert.deepEqual([style?.primary_style, style?.secondary_style], ['wrestler', 'submission_grappler']);
    assert.equal(style?.scores.wrestling, 97.8);
    assert.equal(style?.division?.scores.wrestling, 98.1);
    assert.equal(style?.population?.min_fights, 3);
    assert.equal(api.lastMeta?.fighter_id, 397);
    assert.equal(await api.fighterStyle('new-signing'), null);
    assert.equal(calls[1]!.url.pathname, '/v1/fighters/new-signing/style');
    assert.match(String(api.lastMeta?.note), /No style profile/);
  });

  it('Fight DNA: the profile, prime against prime and one board', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: { peak: { kicks: 84 } }, meta: { fighter_id: 1116, reliability: { kicks: 'medium' } } } },
      { body: { data: null, meta: { fighter_id: 12, note: 'No Fight DNA: it needs' } } },
      { body: { data: { edges: { a: 9, b: 4, even: 2 } }, meta: {} } },
      { body: { data: [{ rank: 1, peak: 98 }], meta: { total: 40 } } },
    ]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    assert.equal((await api.fighterDna('yair-rodriguez'))?.peak.kicks, 84);
    assert.equal(calls[0]!.url.pathname, '/v1/fighters/yair-rodriguez/dna');
    assert.equal(await api.fighterDna('new-signing'), null);
    assert.equal((await api.compareDna('khabib-nurmagomedov', 'islam-makhachev', { b_at: 'now' }))?.edges.a, 9);
    assert.equal(calls[2]!.url.pathname + calls[2]!.url.search, '/v1/dna/compare?a=khabib-nurmagomedov&b=islam-makhachev&b_at=now');
    assert.equal((await api.dnaLeaders('power', { by: 'peak', division: 'heavyweight', limit: 5 }))[0]?.peak, 98);
    assert.equal(calls[3]!.url.pathname + calls[3]!.url.search, '/v1/dna/leaders?skill=power&by=peak&division=heavyweight&limit=5');
  });

  it('on the free plan every one of them throws tier_required, without a retry', async () => {
    const refusal = { status: 403, body: { error: { code: 'tier_required', message: 'Official weigh-ins need a Hobby plan or higher.', request_id: 'r2' } } };
    const isTier = (e: unknown) => e instanceof FightAPIError && e.code === 'tier_required' && e.status === 403;
    const { calls, fetchImpl } = stub([refusal]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    await assert.rejects(() => api.eventWeighIns('ufc-207-2016-12-30'), isTier);
    await assert.rejects(() => api.fightWeighIns(23411), isTier);
    await assert.rejects(() => api.fighterWeighIns('johny-hendricks'), isTier);
    await assert.rejects(() => api.fighterStyle('islam-makhachev'), isTier);
    await assert.rejects(() => api.fighterDna('max-holloway'), isTier);
    assert.equal(calls.length, 5);
  });
});

describe('webhook event kinds', () => {
  it('WEBHOOK_EVENTS lists all twelve kinds; the round-level five are a subset', () => {
    assert.deepEqual([...WEBHOOK_EVENTS], [
      'event.announced', 'event.completed', 'fight.result', 'card.changed', 'odds.moved', 'roster.changed',
      'event.started', 'fight.started', 'round.started', 'round.ended', 'fight.ended', 'fight.stats_ready',
    ]);
    assert.deepEqual([...LIVE_WEBHOOK_EVENTS], ['event.started', 'fight.started', 'round.started', 'round.ended', 'fight.ended']);
    for (const k of LIVE_WEBHOOK_EVENTS) assert.ok((WEBHOOK_EVENTS as readonly string[]).includes(k));
    assert.equal(VERSION, '0.14.0');
  });

  it('createWebhookEndpoint posts the round-level kinds as given', async () => {
    const { calls, fetchImpl } = stub([{ status: 201, body: { data: { id: 2, url: 'https://example.com/h', events: [...LIVE_WEBHOOK_EVENTS], secret: 'whsec_x' } } }]);
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl });
    const ep = await api.createWebhookEndpoint('https://example.com/h', LIVE_WEBHOOK_EVENTS);
    assert.equal(ep.secret, 'whsec_x');
    assert.equal(calls[0]!.init.method, 'POST');
    assert.deepEqual(JSON.parse(String(calls[0]!.init.body)), {
      url: 'https://example.com/h',
      events: ['event.started', 'fight.started', 'round.started', 'round.ended', 'fight.ended'],
    });
  });

  it('the delivery types describe the round-level bodies', () => {
    // A `round.ended` body as the dispatcher builds it: unofficial per-corner
    // totals; and a `fight.ended` whose decision is still being read.
    const ended: WebhookDelivery<'round.ended'> = {
      id: 'whd_1', type: 'round.ended', sent_at: '2026-12-13T04:21:07.000Z',
      data: {
        fight_id: 83379, event: { id: 9001, slug: 'ufc-332', title: 'UFC 332', org: 'ufc' },
        fighter_a: { id: 11402, name: 'Corner A' }, fighter_b: { id: 9166, name: 'Corner B' },
        round: 1, scheduled_rounds: 3, time: '5:00', elapsed_sec: 300, ended_early: false,
        stats: {
          a: { knockdowns: 0, sig_strikes_landed: 21, sig_strikes_attempted: 48, total_strikes_landed: 30, total_strikes_attempted: 59, takedowns_landed: 1, takedowns_attempted: 2, submission_attempts: 0, reversals: 0, control_time_sec: 64 },
          b: null,
        },
        occurred_at: '2026-12-13T04:21:05.000Z', unofficial: true,
      },
    };
    const over: LiveWebhookEvent = {
      fight_id: 83379, event: ended.data.event, fighter_a: ended.data.fighter_a, fighter_b: ended.data.fighter_b,
      round: 3, scheduled_rounds: 3, time: '5:00', elapsed_sec: 300, went_the_distance: true, unofficial_result: null,
      occurred_at: '2026-12-13T04:33:00.000Z', unofficial: true,
    };
    assert.equal(ended.data.stats?.a?.sig_strikes_landed, 21);
    assert.equal(ended.data.unofficial, true);
    assert.equal(over.unofficial_result, null);
  });
});

describe('429 retries', () => {
  const rateLimited = (retryAfter: string | null = '7') => ({
    status: 429,
    body: { error: { code: 'rate_limited', message: 'Per-minute limit of 10', request_id: 'req_rl' } },
    headers: (retryAfter === null ? {} : { 'Retry-After': retryAfter }) as Record<string, string>,
  });
  const recorder = () => {
    const waits: number[] = [];
    return { waits, sleep: async (ms: number) => void waits.push(ms) };
  };

  it('waits out a per-minute 429 on a GET and retries', async () => {
    const { calls, fetchImpl } = stub([rateLimited('7'), { body: { data: [{ slug: 'ufc' }] } }]);
    const { waits, sleep } = recorder();
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl, sleep });
    assert.deepEqual(await api.orgs(), [{ slug: 'ufc' }]);
    assert.equal(calls.length, 2);
    assert.equal(waits.length, 1);
    assert.ok(waits[0]! >= 7000 && waits[0]! < 7500, `waited ${waits[0]}ms`); // Retry-After + jitter
  });

  it('retries mid-pagination and keeps the cursor', async () => {
    const { calls, fetchImpl } = stub([
      { body: { data: [{ slug: 'a' }], meta: { pagination: { next_cursor: 'C2', has_more: true } } } },
      rateLimited('3'),
      { body: { data: [{ slug: 'b' }], meta: { pagination: { next_cursor: null, has_more: false } } } },
    ]);
    const { waits, sleep } = recorder();
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl, sleep });
    const slugs: string[] = [];
    for await (const e of api.events({ org: 'ufc' })) slugs.push(e.slug);
    assert.deepEqual(slugs, ['a', 'b']);
    assert.equal(calls[2]!.url.searchParams.get('cursor'), 'C2');
    assert.equal(waits.length, 1);
  });

  it('is bounded: after maxRetries the 429 throws', async () => {
    const { calls, fetchImpl } = stub([rateLimited('1')]);
    const { waits, sleep } = recorder();
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl, sleep });
    await assert.rejects(api.orgs(), (e: unknown) => e instanceof FightAPIError && e.status === 429 && e.code === 'rate_limited');
    assert.equal(calls.length, 4); // 1 + 3 retries
    assert.equal(waits.length, 3);
  });

  it('maxRetries: 0 disables retrying', async () => {
    const { calls, fetchImpl } = stub([rateLimited('1')]);
    const { waits, sleep } = recorder();
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl, sleep, maxRetries: 0 });
    await assert.rejects(api.orgs(), FightAPIError);
    assert.equal(calls.length, 1);
    assert.equal(waits.length, 0);
  });

  it('rejects a negative or fractional maxRetries', () => {
    assert.throws(() => new FightAPI({ apiKey: 'k', maxRetries: -1 }), RangeError);
    assert.throws(() => new FightAPI({ apiKey: 'k', maxRetries: 1.5 }), RangeError);
  });

  it('the monthly quota throws at once, even with a short Retry-After', async () => {
    // Seconds before the month rolls over the quota's Retry-After is short —
    // the problem code, not the header, is what says "do not wait".
    const { calls, fetchImpl } = stub([
      { status: 429, body: { error: { code: 'quota_exceeded', message: 'Monthly quota', request_id: 'r' } }, headers: { 'Retry-After': '20' } },
    ]);
    const { waits, sleep } = recorder();
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl, sleep });
    await assert.rejects(api.orgs(), (e: unknown) => e instanceof FightAPIError && e.code === 'quota_exceeded');
    assert.equal(calls.length, 1);
    assert.equal(waits.length, 0);
  });

  for (const ra of [null, '3600', 'soon']) {
    it(`a 429 with Retry-After ${JSON.stringify(ra)} throws at once`, async () => {
      const { calls, fetchImpl } = stub([rateLimited(ra)]);
      const { waits, sleep } = recorder();
      const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl, sleep });
      await assert.rejects(api.orgs(), FightAPIError);
      assert.equal(calls.length, 1);
      assert.equal(waits.length, 0);
    });
  }

  it('never replays a POST', async () => {
    const { calls, fetchImpl } = stub([rateLimited('2')]);
    const { waits, sleep } = recorder();
    const api = new FightAPI({ apiKey: 'k', fetch: fetchImpl, sleep });
    await assert.rejects(api.createWebhookEndpoint('https://example.com/h', ['fight.result']), FightAPIError);
    assert.equal(calls.length, 1);
    assert.equal(waits.length, 0);
  });
});
