import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

interface MockState {
  tournaments: Array<{
    id: string;
    season_id: string;
    tournament_name?: string;
    tournament_type?: string;
    display_order?: number;
  }>;
  realplayerstats: Array<Record<string, any>>;
  player_seasons: Array<Record<string, any>>;
  fixtures: Array<Record<string, any>>;
  matchups: Array<Record<string, any>>;
  teamstats: Array<Record<string, any>>;
  insertedAwards: Array<Record<string, any>>;
}

let dbState: MockState;
const recordedQueries: Array<{ sql: string; values: unknown[] }> = [];

function normalizeQuery(strings: TemplateStringsArray | string, values: unknown[]): string {
  if (typeof strings === 'string') return strings;
  return strings
    .reduce((acc, part, idx) => acc + part + (idx < values.length ? `$${idx + 1}` : ''), '')
    .replace(/\s+/g, ' ')
    .trim();
}

function executeMockQuery(rawSql: string, values: unknown[]): any[] {
  const q = rawSql.replace(/\s+/g, ' ').trim();
  const qLower = q.toLowerCase();
  recordedQueries.push({ sql: q, values });

  // 1. Tournament lookup for season resolution
  if (qLower.includes('from tournaments') && qLower.includes('season_id')) {
    const tournamentId = values.find((v) => typeof v === 'string');
    return dbState.tournaments
      .filter((t) => !tournamentId || t.id === tournamentId)
      .slice(0, 1);
  }

  // 2. Matchups joined with fixtures (tournament-scoped aggregation)
  if (qLower.includes('from matchups') && qLower.includes('join fixtures')) {
    const tournamentId = values.find(
      (v) =>
        typeof v === 'string' &&
        (dbState.tournaments.some((t) => t.id === v) ||
          dbState.fixtures.some((f) => f.tournament_id === v))
    ) as string | undefined;

    const numericValues = values.filter((v): v is number => typeof v === 'number');
    let startRound: number | undefined;
    let endRound: number | undefined;

    if (qLower.includes('round_number >=') && qLower.includes('round_number <=')) {
      startRound = numericValues[0];
      endRound = numericValues[1];
    } else if (qLower.includes('round_number >=')) {
      startRound = numericValues[0];
    } else if (qLower.includes('round_number <=')) {
      endRound = numericValues[0];
    }

    const fixtureById = new Map(dbState.fixtures.map((f) => [f.id, f]));
    const rows: Array<Record<string, any>> = [];

    const playerIdArrays = values.filter((v): v is string[] => Array.isArray(v));
    const singlePlayerId = qLower.includes('m.home_player_id = $')
      ? (values.find((v) => typeof v === 'string' && !v.startsWith('SSPSLS') && !dbState.tournaments.some((t) => t.id === v)) as string | undefined)
      : undefined;

    for (const m of dbState.matchups) {
      const f = fixtureById.get(m.fixture_id);
      if (!f) continue;
      if (tournamentId && f.tournament_id !== tournamentId) continue;
      if (qLower.includes("status = 'completed'") && f.status !== 'completed') continue;
      if (qLower.includes('is_null is not true') && m.is_null) continue;
      if (startRound !== undefined && Number(f.round_number) < startRound) continue;
      if (endRound !== undefined && Number(f.round_number) > endRound) continue;

      if (playerIdArrays.length > 0 && qLower.includes('any(')) {
        const wantedIds = new Set(playerIdArrays.flat());
        const mHomeIds: string[] = Array.isArray(m.home_player_ids)
          ? m.home_player_ids
          : [m.home_player_id].filter(Boolean);
        const mAwayIds: string[] = Array.isArray(m.away_player_ids)
          ? m.away_player_ids
          : [m.away_player_id].filter(Boolean);
        const anyMatch = [...mHomeIds, ...mAwayIds].some((id) => wantedIds.has(id));
        if (!anyMatch) continue;
      } else if (singlePlayerId && qLower.includes('m.home_player_id =')) {
        const mHomeIds: string[] = Array.isArray(m.home_player_ids)
          ? m.home_player_ids
          : [m.home_player_id].filter(Boolean);
        const mAwayIds: string[] = Array.isArray(m.away_player_ids)
          ? m.away_player_ids
          : [m.away_player_id].filter(Boolean);
        if (!mHomeIds.includes(singlePlayerId) && !mAwayIds.includes(singlePlayerId)) continue;
      }

      const rpsHome = dbState.realplayerstats.find((r) => r.player_id === m.home_player_id && r.season_id === f.season_id);
      const rpsAway = dbState.realplayerstats.find((r) => r.player_id === m.away_player_id && r.season_id === f.season_id);
      const tournamentMeta = dbState.tournaments.find((t) => t.id === f.tournament_id);

      rows.push({
        ...m,
        season_id: f.season_id,
        round_number: f.round_number,
        tournament_id: f.tournament_id,
        tournament_name: tournamentMeta?.tournament_name ?? null,
        tournament_type: tournamentMeta?.tournament_type ?? null,
        tournament_display_order: tournamentMeta?.display_order ?? 9999,
        knockout_round: f.knockout_round ?? null,
        leg: f.leg ?? null,
        group_name: f.group_name ?? null,
        motm_player_id: f.motm_player_id ?? null,
        home_team_id: f.home_team_id,
        home_team_name: f.home_team_name ?? 'Home Team',
        away_team_id: f.away_team_id,
        away_team_name: f.away_team_name ?? 'Away Team',
        home_category: rpsHome?.category ?? null,
        away_category: rpsAway?.category ?? null,
        fixture_status: f.status,
      });
    }

    return rows;
  }

  // 2b. teamstats queries
  if (qLower.includes('from teamstats')) {
    const tournamentId = values.find((v) => typeof v === 'string' && !v.startsWith('SSPSLS') || v === 'SSPSLS19L') as string | undefined;
    return dbState.teamstats
      .filter((t) => !tournamentId || t.tournament_id === tournamentId)
      .sort((a, b) => b.points - a.points);
  }

  // 2c. player_awards insert (auto-award test)
  if (qLower.includes('insert into player_awards')) {
    const [player_id, player_name, season_id, tournament_id, award_category, award_type, award_position, player_category, awarded_by, notes, performance_stats] = values;
    const row = {
      id: dbState.insertedAwards.length + 1,
      player_id,
      player_name,
      season_id,
      tournament_id,
      award_category,
      award_type,
      award_position,
      player_category,
      awarded_by,
      notes,
      performance_stats,
    };
    dbState.insertedAwards.push(row);
    return [row];
  }

  // 3. Participating team IDs from fixtures
  if (qLower.includes('home_team_id as team_id') && qLower.includes('from fixtures')) {
    const tournamentId = values.find((v) => typeof v === 'string') as string | undefined;
    const teamIds = new Set<string>();
    for (const f of dbState.fixtures) {
      if (!tournamentId || f.tournament_id === tournamentId) {
        if (f.home_team_id) teamIds.add(f.home_team_id);
        if (f.away_team_id) teamIds.add(f.away_team_id);
      }
    }
    return Array.from(teamIds).map((team_id) => ({ team_id }));
  }

  // 4. player_seasons roster lookup (S16-S17)
  if (qLower.includes('from player_seasons')) {
    const seasonId = values.find((v) => typeof v === 'string') as string | undefined;
    return dbState.player_seasons.filter((p) => !seasonId || p.season_id === seasonId);
  }

  // 5. realplayerstats lookup (S18+ roster or Overall/Historical query)
  if (qLower.includes('from realplayerstats')) {
    let rows = [...dbState.realplayerstats];
    const stringVals = values.filter((v): v is string => typeof v === 'string');

    if (qLower.includes("tournament_id = 'historical'")) {
      rows = rows.filter((r) => r.tournament_id === 'historical');
    }

    if (qLower.includes('where id = $') && qLower.includes('player_id = $')) {
      const [idOrPid, pidVal, seasonVal] = stringVals;
      rows = rows.filter(
        (r) => r.id === idOrPid || (r.player_id === pidVal && (!seasonVal || r.season_id === seasonVal))
      );
      return rows.slice(0, 1);
    }

    if (qLower.includes('team_id =') && qLower.includes('season_id =')) {
      const [tId1, tId2, sId] = stringVals;
      rows = rows.filter(
        (r) => (r.team_id === tId1 || r.team_id === tId2) && r.season_id === sId
      );
      return rows;
    }

    if (qLower.includes('season_id =') && !qLower.includes('or season_id =')) {
      const seasonVal = stringVals.find((s) => s.startsWith('SSPSLS'));
      if (seasonVal) {
        rows = rows.filter((r) => r.season_id === seasonVal);
      }
    } else if (qLower.includes('tournament_id =') && qLower.includes('or season_id =')) {
      rows = rows.filter((r) =>
        stringVals.some((s) => r.tournament_id === s || r.season_id === s)
      );
    }

    return rows;
  }

  return [];
}

const mockSql: any = vi.fn(async (strings: TemplateStringsArray | string, ...values: unknown[]) => {
  const q = normalizeQuery(strings, values);
  return executeMockQuery(q, values);
});

mockSql.query = vi.fn(async (rawSql: string, values: unknown[] = []) => {
  return executeMockQuery(rawSql, values);
});

vi.mock('@/lib/neon/tournament-config', () => ({
  getTournamentDb: () => mockSql,
}));

vi.mock('@/lib/neon/main-config', () => ({
  getMainDb: () => mockSql,
}));

vi.mock('@/lib/neon/admin-db-wrapper', () => ({
  adminDb: {
    collection: (name: string) => ({
      get: async () => ({ docs: [] }),
      doc: (docId: string) => ({
        get: async () => {
          if (name === 'team_seasons' && docId === 'user_T1_SSPSLS19') {
            return {
              exists: true,
              id: 'user_T1_SSPSLS19',
              data: () => ({ team_id: 'T1', team_name: 'Team Alpha' }),
            };
          }
          return { exists: false, id: docId, data: () => ({}) };
        },
      }),
      where: () => ({
        where: () => ({
          where: () => ({
            limit: () => ({ get: async () => ({ empty: true, docs: [] }) }),
          }),
        }),
      }),
    }),
  },
}));

vi.mock('@/lib/auth-helper', () => ({
  verifyAuth: vi.fn(async () => ({
    authenticated: true,
    userId: 'user_T1',
    role: 'team',
  })),
}));

vi.mock('@/lib/notifications/send-notification', () => ({
  sendNotificationToSeason: vi.fn(async () => ({})),
}));

import { GET } from '@/app/api/stats/players/route';
import { POST as previewAwards } from '@/app/api/player-awards/preview/route';
import { POST as autoAwardPlayers } from '@/app/api/player-awards/auto-award/route';
import { GET as getCommitteePlayerStats } from '@/app/api/committee/player-stats/route';
import { GET as getCommitteeMatchdayStats } from '@/app/api/committee/player-matchday-stats/route';
import { GET as getTeamPlayerStats } from '@/app/api/team/player-stats/route';
import { GET as getTeamMatchdayStats } from '@/app/api/team/player-matchday-stats/route';
import { GET as getLeaderboard } from '@/app/api/stats/leaderboard/route';

function createBaseMockState(): MockState {
  return {
    insertedAwards: [],
    teamstats: [
      { team_id: 'T1', team_name: 'Team Alpha', tournament_id: 'SSPSLS19L', season_id: 'SSPSLS19', points: 6, goal_difference: 7, goals_for: 10 },
      { team_id: 'T2', team_name: 'Team Beta', tournament_id: 'SSPSLS19L', season_id: 'SSPSLS19', points: 1, goal_difference: -2, goals_for: 3 },
      { team_id: 'T2', team_name: 'Team Beta', tournament_id: 'sspsls19_triple_threat', season_id: 'SSPSLS19', points: 3, goal_difference: 1, goals_for: 5 },
    ],
    tournaments: [
      { id: 'SSPSLS19L', season_id: 'SSPSLS19', tournament_name: 'SS League S19', tournament_type: 'league', display_order: 1 },
      { id: 'sspsls19_triple_threat', season_id: 'SSPSLS19', tournament_name: 'Triple Threat S19', tournament_type: 'triple_threat', display_order: 2 },
      { id: 'SSPSLS16L', season_id: 'SSPSLS16', tournament_name: 'SS League S16', tournament_type: 'league', display_order: 1 },
    ],
    // Inflated season totals in realplayerstats prove that tournamentId filtering does NOT
    // fall through to overall realplayerstats rows.
    realplayerstats: [
      {
        id: 'rps_p1',
        player_id: 'p1',
        player_name: 'Player One',
        season_id: 'SSPSLS19',
        tournament_id: null,
        team: 'Team Alpha',
        team_id: 'T1',
        category: 'Legend',
        base_price: 200,
        matches_played: 25,
        wins: 20,
        draws: 3,
        losses: 2,
        goals_scored: 60,
        goals_conceded: 15,
        clean_sheets: 10,
        points: 180,
        motm_awards: 7,
      },
      {
        id: 'rps_p2',
        player_id: 'p2',
        player_name: 'Player Two',
        season_id: 'SSPSLS19',
        tournament_id: null,
        team: 'Team Alpha',
        team_id: 'T1',
        category: 'Classic',
        base_price: 120,
        matches_played: 25,
        wins: 15,
        draws: 5,
        losses: 5,
        goals_scored: 40,
        goals_conceded: 20,
        clean_sheets: 6,
        points: 140,
        motm_awards: 4,
      },
      {
        id: 'rps_p3',
        player_id: 'p3',
        player_name: 'Player Three',
        season_id: 'SSPSLS19',
        tournament_id: null,
        team: 'Team Beta',
        team_id: 'T2',
        category: 'Classic',
        base_price: 110,
        matches_played: 25,
        wins: 10,
        draws: 5,
        losses: 10,
        goals_scored: 30,
        goals_conceded: 35,
        clean_sheets: 3,
        points: 95,
        motm_awards: 2,
      },
      {
        id: 'rps_p4',
        player_id: 'p4',
        player_name: 'Player Four',
        season_id: 'SSPSLS19',
        tournament_id: null,
        team: 'Team Beta',
        team_id: 'T2',
        category: 'Legend',
        base_price: 180,
        matches_played: 25,
        wins: 12,
        draws: 4,
        losses: 9,
        goals_scored: 32,
        goals_conceded: 28,
        clean_sheets: 4,
        points: 110,
        motm_awards: 1,
      },
      // Team T3 only participates in SSPSLS19L, not in Triple Threat
      {
        id: 'rps_p5',
        player_id: 'p5',
        player_name: 'League Only Player',
        season_id: 'SSPSLS19',
        tournament_id: null,
        team: 'Team Gamma',
        team_id: 'T3',
        category: 'Classic',
        base_price: 100,
        matches_played: 10,
        wins: 4,
        draws: 2,
        losses: 4,
        goals_scored: 12,
        goals_conceded: 11,
        clean_sheets: 2,
        points: 115,
        motm_awards: 1,
      },
      // Historical / < S16 stats stored directly in realplayerstats
      {
        id: 'rps_s15_1',
        player_id: 'p15_1',
        player_name: 'Retro Star',
        season_id: 'SSPSLS15',
        tournament_id: 'historical',
        team: 'Retro FC',
        team_id: 'T15_1',
        category: 'Legend',
        base_price: 100,
        matches_played: 14,
        wins: 11,
        draws: 2,
        losses: 1,
        goals_scored: 33,
        goals_conceded: 10,
        clean_sheets: 6,
        points: 155,
        motm_awards: 5,
      },
    ],
    player_seasons: [
      {
        id: 'ps_16_1',
        player_id: 'p16_a',
        player_name: 'Season 16 Striker',
        season_id: 'SSPSLS16',
        team: 'S16 Alpha',
        team_id: 'T16_1',
        category: 'Legend',
        base_points: 150,
      },
      {
        id: 'ps_16_2',
        player_id: 'p16_b',
        player_name: 'Season 16 Keeper',
        season_id: 'SSPSLS16',
        team: 'S16 Beta',
        team_id: 'T16_2',
        category: 'Classic',
        base_points: 120,
      },
    ],
    fixtures: [
      {
        id: 'f_league_r1',
        season_id: 'SSPSLS19',
        tournament_id: 'SSPSLS19L',
        round_number: 1,
        status: 'completed',
        home_team_id: 'T1',
        away_team_id: 'T2',
        motm_player_id: 'p1',
      },
      {
        id: 'f_league_r2',
        season_id: 'SSPSLS19',
        tournament_id: 'SSPSLS19L',
        round_number: 2,
        status: 'completed',
        home_team_id: 'T1',
        away_team_id: 'T3',
        motm_player_id: null,
      },
      {
        id: 'f_tt_r1',
        season_id: 'SSPSLS19',
        tournament_id: 'sspsls19_triple_threat',
        round_number: 1,
        status: 'completed',
        home_team_id: 'T1',
        away_team_id: 'T2',
        motm_player_id: 'p2',
      },
      {
        id: 'f_s16_r1',
        season_id: 'SSPSLS16',
        tournament_id: 'SSPSLS16L',
        round_number: 1,
        status: 'completed',
        home_team_id: 'T16_1',
        away_team_id: 'T16_2',
        motm_player_id: 'p16_a',
      },
    ],
    matchups: [
      // League R1: p1 (T1, Legend) 3-1 p3 (T2, Classic); p2 (T1, Classic) 2-2 p4 (T2, Legend)
      {
        id: 'm_l_r1_1',
        fixture_id: 'f_league_r1',
        match_mode: '1v1',
        home_player_id: 'p1',
        home_player_name: 'Player One',
        away_player_id: 'p3',
        away_player_name: 'Player Three',
        home_goals: 3,
        away_goals: 1,
      },
      {
        id: 'm_l_r1_2',
        fixture_id: 'f_league_r1',
        match_mode: '1v1',
        home_player_id: 'p2',
        home_player_name: 'Player Two',
        away_player_id: 'p4',
        away_player_name: 'Player Four',
        home_goals: 2,
        away_goals: 2,
      },
      // League R2: p1 (T1) 5-0 p5 (T3)
      {
        id: 'm_l_r2_1',
        fixture_id: 'f_league_r2',
        match_mode: '1v1',
        home_player_id: 'p1',
        home_player_name: 'Player One',
        away_player_id: 'p5',
        away_player_name: 'League Only Player',
        home_goals: 5,
        away_goals: 0,
      },
      // Triple Threat R1:
      // Co-op 2v2: [p1, p2] 4 - 0 [p3, p4] -> clean sheet & win & +4 goals for p1 & p2
      // 1v1: p1 1 - 2 p3 -> loss for p1, win for p3
      {
        id: 'm_tt_r1_1',
        fixture_id: 'f_tt_r1',
        match_mode: 'coop',
        home_player_id: 'p1',
        home_player_name: 'Player One & Player Two',
        home_player_ids: ['p1', 'p2'],
        home_player_names: ['Player One', 'Player Two'],
        away_player_id: 'p3',
        away_player_name: 'Player Three & Player Four',
        away_player_ids: ['p3', 'p4'],
        away_player_names: ['Player Three', 'Player Four'],
        home_goals: 4,
        away_goals: 0,
      },
      {
        id: 'm_tt_r1_2',
        fixture_id: 'f_tt_r1',
        match_mode: '1v1',
        home_player_id: 'p1',
        home_player_name: 'Player One',
        away_player_id: 'p3',
        away_player_name: 'Player Three',
        home_goals: 1,
        away_goals: 2,
      },
      // S16 R1: p16_a 8 - 1 p16_b (goal diff +7 capped to +5 / -5; base 100 +/- 5)
      {
        id: 'm_s16_r1_1',
        fixture_id: 'f_s16_r1',
        match_mode: '1v1',
        home_player_id: 'p16_a',
        home_player_name: 'Season 16 Striker',
        away_player_id: 'p16_b',
        away_player_name: 'Season 16 Keeper',
        home_goals: 8,
        away_goals: 1,
      },
    ],
  };
}

describe('GET /api/stats/players tournament filtering', () => {
  beforeEach(() => {
    dbState = createBaseMockState();
    recordedQueries.length = 0;
    mockSql.mockClear();
    mockSql.query.mockClear();
  });

  it('returns distinct tournament-scoped stats when both tournamentId and seasonId are supplied', async () => {
    const leagueReq = new NextRequest(
      'http://localhost/api/stats/players?tournamentId=SSPSLS19L&seasonId=SSPSLS19&sortBy=points&limit=50'
    );
    const leagueRes = await GET(leagueReq);
    const leagueJson = await leagueRes.json();

    const ttReq = new NextRequest(
      'http://localhost/api/stats/players?tournamentId=sspsls19_triple_threat&seasonId=SSPSLS19&sortBy=points&limit=50'
    );
    const ttRes = await GET(ttReq);
    const ttJson = await ttRes.json();

    expect(leagueRes.status).toBe(200);
    expect(ttRes.status).toBe(200);
    expect(leagueJson.success).toBe(true);
    expect(ttJson.success).toBe(true);

    const leagueById = new Map<string, any>(
      leagueJson.data.map((r: any) => [r.player_id, r])
    );
    const ttById = new Map<string, any>(ttJson.data.map((r: any) => [r.player_id, r]));

    // League stats (R1 + R2) for p1: 2 matches, 2 wins, 8 GF, 1 GA, 1 CS, 1 MOTM (NOT season 25 matches / 60 GF / 180 pts)
    expect(leagueById.get('p1')).toMatchObject({
      player_id: 'p1',
      matches_played: 2,
      wins: 2,
      draws: 0,
      losses: 0,
      goals_scored: 8,
      goals_conceded: 1,
      clean_sheets: 1,
      motm_awards: 1,
    });
    expect(leagueById.get('p1').points).not.toBe(180);

    // Team T3 / p5 is in SSPSLS19L, excluded from sspsls19_triple_threat participating teams
    expect(leagueById.has('p5')).toBe(true);
    expect(ttById.has('p5')).toBe(false);

    // Triple Threat stats for p1: Co-op 2v2 (4-0) + 1v1 (1-2) => 2 matches, 1W 0D 1L, 5 GF, 2 GA, 1 CS, 0 MOTM
    expect(ttById.get('p1')).toMatchObject({
      player_id: 'p1',
      matches_played: 2,
      wins: 1,
      draws: 0,
      losses: 1,
      goals_scored: 5,
      goals_conceded: 2,
      clean_sheets: 1,
      motm_awards: 0,
    });

    // Co-op 2v2 credits partner p2 too, plus MOTM on f_tt_r1
    expect(ttById.get('p2')).toMatchObject({
      player_id: 'p2',
      matches_played: 1,
      wins: 1,
      goals_scored: 4,
      goals_conceded: 0,
      clean_sheets: 1,
      motm_awards: 1,
    });

    // Crucially, League vs Triple Threat payloads are not identical
    expect(leagueById.get('p1').goals_scored).not.toBe(ttById.get('p1').goals_scored);
    expect(leagueById.get('p2').clean_sheets).toBe(0);
    expect(ttById.get('p2').clean_sheets).toBe(1);
  });

  it('queries season-wide realplayerstats directly in Overall mode (no tournamentId)', async () => {
    const overallReq = new NextRequest(
      'http://localhost/api/stats/players?seasonId=SSPSLS19&sortBy=points&limit=2'
    );
    const res = await GET(overallReq);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data).toHaveLength(2);
    expect(json.data[0]).toMatchObject({
      player_id: 'p1',
      matches_played: 25,
      goals_scored: 60,
      points: 180,
    });
    expect(json.data[1]).toMatchObject({
      player_id: 'p2',
      points: 140,
    });

    // Should not aggregate matchups in Overall mode
    expect(
      recordedQueries.some((q) => q.sql.toLowerCase().includes('from matchups'))
    ).toBe(false);
  });

  it('applies startRound and endRound within tournamentId with computed points', async () => {
    const round2Req = new NextRequest(
      'http://localhost/api/stats/players?tournamentId=SSPSLS19L&seasonId=SSPSLS19&startRound=2&endRound=2'
    );
    const res = await GET(round2Req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);

    const byId = new Map<string, any>(json.data.map((r: any) => [r.player_id, r]));

    // Round 2 only includes players who actually played in Round 2 (p1 vs p5)
    expect(byId.get('p1')).toMatchObject({
      player_id: 'p1',
      matches_played: 1,
      wins: 1,
      goals_scored: 5,
      goals_conceded: 0,
      clean_sheets: 1,
      motm_awards: 0,
    });
    expect(byId.get('p1').points).toBeGreaterThan(0);

    expect(byId.get('p5')).toMatchObject({
      player_id: 'p5',
      matches_played: 1,
      losses: 1,
      goals_scored: 0,
      goals_conceded: 5,
    });

    // Players who did not appear in Round 2 (p3 only played Round 1) are omitted
    expect(byId.has('p3')).toBe(false);
  });

  it('uses capped +-5 goal-diff scoring for S16-S17 and realplayerstats fallback for historical/<S16', async () => {
    const s16Req = new NextRequest(
      'http://localhost/api/stats/players?tournamentId=SSPSLS16L&seasonId=SSPSLS16'
    );
    const s16Res = await GET(s16Req);
    const s16Json = await s16Res.json();

    expect(s16Res.status).toBe(200);
    expect(s16Json.success).toBe(true);

    const s16ById = new Map<string, any>(s16Json.data.map((r: any) => [r.player_id, r]));
    // 8 - 1 = +7 -> net match points capped at +5 for winner, -5 for loser (base_points kept separate)
    expect(s16ById.get('p16_a')).toMatchObject({
      player_id: 'p16_a',
      goals_scored: 8,
      goals_conceded: 1,
      points: 5,
      base_points: 150,
    });
    expect(s16ById.get('p16_b')).toMatchObject({
      player_id: 'p16_b',
      goals_scored: 1,
      goals_conceded: 8,
      points: -5,
      base_points: 120,
    });

    const histReq = new NextRequest(
      'http://localhost/api/stats/players?tournamentId=historical&seasonId=SSPSLS15'
    );
    const histRes = await GET(histReq);
    const histJson = await histRes.json();

    expect(histRes.status).toBe(200);
    expect(histJson.success).toBe(true);
    expect(histJson.data).toHaveLength(1);
    expect(histJson.data[0]).toMatchObject({
      player_id: 'p15_1',
      season_id: 'SSPSLS15',
      tournament_id: 'historical',
      points: 155,
    });
  });

  it('scopes player-awards preview & auto-award Golden Ball and Best <Category> to the chosen tournament', async () => {
    // In realplayerstats, p5 has inflated season points (115), but in sspsls19_triple_threat T3 isn't even playing
    // and in SSPSLS19L p1 has 16 pts vs p5 0 pts (loss). So Golden Ball in SSPSLS19L must be p1, NOT season p5 or p1's 180 season pts.
    dbState.realplayerstats.find((r) => r.player_id === 'p1')!.category = 'RED';
    dbState.realplayerstats.find((r) => r.player_id === 'p2')!.category = 'WHITE';
    dbState.realplayerstats.find((r) => r.player_id === 'p3')!.category = 'BLUE';
    dbState.realplayerstats.find((r) => r.player_id === 'p4')!.category = 'BLACK';
    dbState.realplayerstats.find((r) => r.player_id === 'p5')!.category = 'WHITE';

    const previewLeagueReq = new NextRequest('http://localhost/api/player-awards/preview', {
      method: 'POST',
      body: JSON.stringify({
        season_id: 'SSPSLS19',
        tournament_id: 'SSPSLS19L',
        award_types: ['Golden Boot', 'Golden Ball', 'Best WHITE'],
      }),
    });
    const previewLeagueRes = await previewAwards(previewLeagueReq);
    const previewLeagueJson = await previewLeagueRes.json();

    expect(previewLeagueRes.status).toBe(200);
    expect(previewLeagueJson.success).toBe(true);

    const byType = new Map<string, any>(
      previewLeagueJson.preview.map((a: any) => [a.award_type, a])
    );
    expect(byType.get('Golden Boot')).toMatchObject({ player_id: 'p1', stats: { goals: 8 } });
    // In SSPSLS19L: p1 beat p3(BLUE => 6) + beat p5(WHITE => 5) = 11 points (NOT stored season 180)
    expect(byType.get('Golden Ball')).toMatchObject({
      player_id: 'p1',
      stats: { points: 11, goals: 8 },
    });
    // Best WHITE in SSPSLS19L is p2 (draw vs BLACK => 3 pts), NOT p5 (loss vs RED => -3, despite p5 having 115 season points!)
    expect(byType.get('Best WHITE')).toMatchObject({
      player_id: 'p2',
      player_category: 'WHITE',
      stats: { points: 3 },
    });

    // Auto-award persists the same tournament-scoped candidates
    const autoReq = new NextRequest('http://localhost/api/player-awards/auto-award', {
      method: 'POST',
      body: JSON.stringify({
        season_id: 'SSPSLS19',
        tournament_id: 'SSPSLS19L',
        award_types: ['Golden Ball', 'Best WHITE'],
      }),
    });
    const autoRes = await autoAwardPlayers(autoReq);
    const autoJson = await autoRes.json();

    expect(autoRes.status).toBe(200);
    expect(autoJson.success).toBe(true);
    expect(dbState.insertedAwards).toHaveLength(2);
    expect(dbState.insertedAwards[0]).toMatchObject({
      player_id: 'p1',
      tournament_id: 'SSPSLS19L',
      award_type: 'Golden Ball',
    });
    expect(dbState.insertedAwards[1]).toMatchObject({
      player_id: 'p2',
      tournament_id: 'SSPSLS19L',
      award_type: 'Best WHITE',
    });
  });

  it('supports tournament_id filtering in committee/team player-stats, matchday stats, and leaderboard APIs with opponent-category scoring', async () => {
    dbState.realplayerstats.find((r) => r.player_id === 'p1')!.category = 'RED';
    dbState.realplayerstats.find((r) => r.player_id === 'p2')!.category = 'WHITE';
    dbState.realplayerstats.find((r) => r.player_id === 'p3')!.category = 'BLUE';
    dbState.realplayerstats.find((r) => r.player_id === 'p4')!.category = 'BLACK';
    dbState.realplayerstats.find((r) => r.player_id === 'p5')!.category = 'WHITE';

    // 1. /api/committee/player-stats with tournament_id
    const commLeagueRes = await getCommitteePlayerStats(
      new NextRequest('http://localhost/api/committee/player-stats?season_id=SSPSLS19&tournament_id=SSPSLS19L')
    );
    const commLeagueJson = await commLeagueRes.json();
    const commP1 = commLeagueJson.players.find((p: any) => p.player_id === 'p1');
    expect(commLeagueRes.status).toBe(200);
    expect(commP1).toMatchObject({ player_id: 'p1', points: 11, goals_scored: 8, matches_played: 2 });

    // 2. /api/committee/player-matchday-stats with tournament_id filters matchdays strictly to that tournament
    const commMatchdayRes = await getCommitteeMatchdayStats(
      new NextRequest('http://localhost/api/committee/player-matchday-stats?player_id=p1&season_id=SSPSLS19&tournament_id=SSPSLS19L')
    );
    const commMatchdayJson = await commMatchdayRes.json();
    expect(commMatchdayRes.status).toBe(200);
    expect(commMatchdayJson.totalPoints).toBe(11);
    expect(commMatchdayJson.matchdayStats).toHaveLength(2);

    // 3. /api/team/player-stats computes exact opponent-category points (NOT hardcoded 8/4/1):
    // In SSPSLS19L: p1 beat BLUE (6) + beat WHITE (5) = 11 pts (hardcoded 8 would give 16!)
    // In sspsls19_triple_threat: p1 won Co-op vs [BLUE, BLACK] ((6+7)/2 = 6.5) + lost 1v1 vs BLUE (-5) = 1.5 pts!
    const teamLeagueRes = await getTeamPlayerStats(
      new NextRequest('http://localhost/api/team/player-stats?season_id=SSPSLS19&tournament_id=SSPSLS19L&from_round=1&to_round=999')
    );
    const teamLeagueJson = await teamLeagueRes.json();
    expect(teamLeagueRes.status).toBe(200);
    expect(teamLeagueJson.players.find((p: any) => p.player_id === 'p1')).toMatchObject({
      player_id: 'p1',
      points: 11,
      matches_played: 2,
      goals_scored: 8,
    });

    const teamTtRes = await getTeamPlayerStats(
      new NextRequest('http://localhost/api/team/player-stats?season_id=SSPSLS19&tournament_id=sspsls19_triple_threat&from_round=1&to_round=999')
    );
    const teamTtJson = await teamTtRes.json();
    expect(teamTtRes.status).toBe(200);
    expect(teamTtJson.players.find((p: any) => p.player_id === 'p1')).toMatchObject({
      player_id: 'p1',
      points: 1.5,
      matches_played: 2,
      goals_scored: 5,
    });

    // Team matchday stats total agrees exactly with summary table points
    const teamMatchdayRes = await getTeamMatchdayStats(
      new NextRequest('http://localhost/api/team/player-matchday-stats?player_id=p1&season_id=SSPSLS19&tournament_id=sspsls19_triple_threat')
    );
    const teamMatchdayJson = await teamMatchdayRes.json();
    expect(teamMatchdayRes.status).toBe(200);
    expect(teamMatchdayJson.totalPoints).toBe(1.5);

    // 3b. Overall breakdown sorts by tournament (never interleaving R1/R1) & distinguishes Co-op team vs individual goals
    const coopRow = dbState.matchups.find((m) => m.id === 'm_tt_r1_1')!;
    coopRow.home_player_goals = [4, 0];
    const overallMatchdayRes = await getCommitteeMatchdayStats(
      new NextRequest('http://localhost/api/committee/player-matchday-stats?player_id=p2&season_id=SSPSLS19')
    );
    const overallMatchdayJson = await overallMatchdayRes.json();
    expect(overallMatchdayRes.status).toBe(200);
    expect(overallMatchdayJson.matchdayStats.map((m: any) => m.tournament_id)).toEqual([
      'SSPSLS19L',
      'sspsls19_triple_threat',
    ]);
    expect(overallMatchdayJson.matchdayStats[0]).toMatchObject({
      tournament_id: 'SSPSLS19L',
      tournament_name: 'SS League S19',
      is_coop: false,
    });
    expect(overallMatchdayJson.matchdayStats[1]).toMatchObject({
      tournament_id: 'sspsls19_triple_threat',
      tournament_name: 'Triple Threat S19',
      is_coop: true,
      goals_scored: 0,
      team_goals_scored: 4,
      team_goals_conceded: 0,
      team_goal_difference: 4,
    });

    // 4. /api/stats/leaderboard respects tournamentId for both player & team
    const lbPlayerRes = await getLeaderboard(
      new NextRequest('http://localhost/api/stats/leaderboard?seasonId=SSPSLS19&tournamentId=SSPSLS19L&type=player')
    );
    const lbPlayerJson = await lbPlayerRes.json();
    expect(lbPlayerRes.status).toBe(200);
    expect(lbPlayerJson.data[0]).toMatchObject({ player_id: 'p1', points: 11 });

    const lbTeamRes = await getLeaderboard(
      new NextRequest('http://localhost/api/stats/leaderboard?seasonId=SSPSLS19&tournamentId=sspsls19_triple_threat&type=team')
    );
    const lbTeamJson = await lbTeamRes.json();
    expect(lbTeamRes.status).toBe(200);
    expect(lbTeamJson.data).toHaveLength(1);
    expect(lbTeamJson.data[0]).toMatchObject({ team_id: 'T2', tournament_id: 'sspsls19_triple_threat' });
  });
});
