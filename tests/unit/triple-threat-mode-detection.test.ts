import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  getTripleThreatSidePlayers,
  isCoopMatchupRecord,
  isTripleThreatFixtureContext,
  isTripleThreatMatchMode,
} from '@/lib/tournament/triple-threat-engine';
import { isTripleThreatFixture } from '@/lib/tournament/fixture-share';

const sqlCalls: Array<{ query: string; values: unknown[] }> = [];

const mockSql = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
  const query = strings.join(' ').replace(/\s+/g, ' ').trim();
  sqlCalls.push({ query, values });

  if (query.includes('SELECT COUNT(*) as count FROM matchups')) {
    return [{ count: 0 }];
  }

  if (query.includes('FROM fixtures f')) {
    return [{
      id: 'SSPSLS19L_leg1_r1_m5',
      season_id: 'SSPSLS19',
      tournament_id: 'SSPSLS19L',
      round_number: 1,
      home_team_id: 'SSPSLT0022',
      away_team_id: 'SSPSLT0006',
      home_team_name: 'Sentinels',
      away_team_name: 'FC Barcelona',
      matchups_created_by: 'user_home',
      scoring_system: 'goals',
      knockout_format: null,
      tournament_type: 'league',
      matchday_format: 'standard',
      home_lineup: null,
    }];
  }

  if (query.includes('UPDATE matchups')) {
    return [{ id: 1 }];
  }

  return [];
});

vi.mock('@/lib/neon/tournament-config', () => ({
  getTournamentDb: () => mockSql,
}));

vi.mock('@/lib/neon/admin-db-wrapper', () => ({
  adminDb: {},
}));

vi.mock('@/lib/neon/auction-config', () => ({
  getAuctionDb: () => mockSql,
}));

vi.mock('@/lib/neon/sync-player-stats', () => ({
  syncPlayerStatsForSeason: vi.fn(async () => {}),
}));

vi.mock('@/lib/notifications/send-notification', () => ({
  sendNotificationToSeason: vi.fn(async () => {}),
}));

vi.mock('@/lib/auth-helper', () => ({
  verifyAuth: vi.fn(async () => ({
    authenticated: true,
    userId: 'admin_1',
    role: 'committee_admin',
  })),
}));

vi.mock('@/lib/lineup-validation', () => ({
  isRoundStartedFromDeadline: vi.fn(() => true),
  materializeTripleThreatMatchups: vi.fn(async () => ({ created: false })),
}));

import {
  POST as createMatchups,
  PUT as updateMatchups,
} from '@/app/api/fixtures/[fixtureId]/matchups/route';

describe('Triple Threat match_mode detection', () => {
  beforeEach(() => {
    sqlCalls.length = 0;
    mockSql.mockClear();
  });

  it('recognizes only coop, duo, and single as Triple Threat match modes', () => {
    expect(isTripleThreatMatchMode('coop')).toBe(true);
    expect(isTripleThreatMatchMode('duo')).toBe(true);
    expect(isTripleThreatMatchMode('single')).toBe(true);
    expect(isTripleThreatMatchMode(' COOP ')).toBe(true);

    expect(isTripleThreatMatchMode('individual')).toBe(false);
    expect(isTripleThreatMatchMode('standard')).toBe(false);
    expect(isTripleThreatMatchMode('')).toBe(false);
    expect(isTripleThreatMatchMode(null)).toBe(false);
    expect(isTripleThreatMatchMode(undefined)).toBe(false);
  });

  it('does not classify standard league fixtures with match_mode="individual" as Triple Threat', () => {
    const leagueFixture = {
      id: 'SSPSLS19L_leg1_r1_m5',
      tournament_id: 'SSPSLS19L',
      tournament_type: 'league',
      matchday_format: 'standard',
      scoring_system: 'goals',
    };
    const standardMatchups = [1, 2, 3, 4, 5].map((position) => ({
      position,
      match_mode: 'individual',
      home_player_id: `h${position}`,
      away_player_id: `a${position}`,
    }));

    expect(isTripleThreatFixture(leagueFixture, standardMatchups)).toBe(false);
    expect(
      isTripleThreatFixture(leagueFixture, [{ position: 1, match_mode: 'coop' }])
    ).toBe(true);
  });

  it('PUT /api/fixtures/[id]/matchups allows 1v1 updates when standard league rows have match_mode="individual"', async () => {
    const bodyMatchups = [1, 2, 3, 4, 5].map((position) => ({
      position,
      match_mode: 'individual',
      match_duration: 6,
      home_player_id: `hp_${position}`,
      home_player_name: `Home ${position}`,
      away_player_id: `ap_${position}`,
      away_player_name: `Away ${position}`,
      home_sub_penalty: position === 1 ? 1 : 0,
      away_sub_penalty: 0,
    }));

    const req = new NextRequest('http://localhost/api/fixtures/SSPSLS19L_leg1_r1_m5/matchups', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matchups: bodyMatchups }),
    });

    const res = await updateMatchups(req, {
      params: Promise.resolve({ fixtureId: 'SSPSLS19L_leg1_r1_m5' }),
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);

    const updateCalls = sqlCalls.filter((c) => c.query.includes('UPDATE matchups'));
    expect(updateCalls).toHaveLength(5);
    expect(updateCalls[0].values[8]).toBe('individual');
    expect(updateCalls[0].values[9]).toBe(6);
  });

  it('does not treat Match #1 of a standard league fixture as a 2v2 Co-op pair or pad TBD slots', () => {
    const standardFixture = {
      id: 'SSPSLS19L_leg1_r1_m5',
      tournament_id: 'SSPSLS19L',
      tournament_type: 'league',
      matchday_format: 'standard',
      scoring_system: 'goals',
      knockout_format: null,
    };
    const match1 = {
      position: 1,
      match_mode: 'individual',
      home_player_id: 'sspslpsl0036',
      home_player_name: 'AASHIQ',
      home_player_ids: null as any,
      away_player_id: 'sspslpsl0093',
      away_player_name: 'JINTO',
      away_player_ids: null as any,
    };

    expect(isTripleThreatFixtureContext(standardFixture, [match1])).toBe(false);
    expect(isCoopMatchupRecord(match1, false)).toBe(false);
    expect(getTripleThreatSidePlayers(match1, 'home', false)).toEqual({
      ids: ['sspslpsl0036'],
      names: ['AASHIQ'],
    });
    expect(getTripleThreatSidePlayers(match1, 'away', false)).toEqual({
      ids: ['sspslpsl0093'],
      names: ['JINTO'],
    });
  });

  it('still treats Match #1 of a Triple Threat fixture as a 2-slot Co-op pair', () => {
    const ttFixture = {
      id: 'sspsls19_triple_threat_ko_r9_m1_first',
      tournament_id: 'SSPSLS19_TRIPLE_THREAT',
      tournament_type: 'triple_threat',
      matchday_format: 'triple_threat',
    };
    const legacyTTMatch1 = {
      position: 1,
      match_mode: null,
      home_player_id: 'p1',
      home_player_name: 'Player 1',
      away_player_id: 'p2',
      away_player_name: 'Player 2',
    };

    expect(isTripleThreatFixtureContext(ttFixture, [legacyTTMatch1])).toBe(true);
    expect(isCoopMatchupRecord(legacyTTMatch1, true)).toBe(true);
    expect(getTripleThreatSidePlayers(legacyTTMatch1, 'home', true)).toEqual({
      ids: ['p1', ''],
      names: ['Player 1', ''],
    });
  });

  it('POST /api/fixtures/[id]/matchups assigns unique sequential positions when payload has duplicate position=1', async () => {
    const dupPayload = [1, 2, 3, 4, 5].map((i) => ({
      position: 1,
      match_duration: i === 5 ? 6 : 8,
      home_player_id: `hp_${i}`,
      home_player_name: `Home ${i}`,
      away_player_id: `ap_${i}`,
      away_player_name: `Away ${i}`,
    }));

    const req = new NextRequest('http://localhost/api/fixtures/SSPSLS19L_leg1_r1_m2/matchups', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        matchups: dupPayload,
        created_by: 'committee_1',
        allow_overwrite: false,
      }),
    });

    const res = await createMatchups(req, {
      params: Promise.resolve({ fixtureId: 'SSPSLS19L_leg1_r1_m2' }),
    });
    expect(res.status).toBe(200);

    const insertCalls = sqlCalls.filter((c) => c.query.includes('INSERT INTO matchups'));
    expect(insertCalls).toHaveLength(5);
    expect(insertCalls.map((c) => c.values[8])).toEqual([1, 2, 3, 4, 5]);
  });

  it('PUT /api/fixtures/[id]/matchups targets rows by id and repairs duplicate positions', async () => {
    const dupRows = [1, 2, 3, 4, 5].map((i) => ({
      id: 3508 + i,
      position: 1,
      match_mode: 'individual',
      match_duration: i === 5 ? 6 : 8,
      home_player_id: `hp_${i}`,
      home_player_name: `Home ${i}`,
      away_player_id: `ap_${i}`,
      away_player_name: `Away ${i}`,
    }));

    const req = new NextRequest('http://localhost/api/fixtures/SSPSLS19L_leg1_r1_m2/matchups', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ matchups: dupRows }),
    });

    const res = await updateMatchups(req, {
      params: Promise.resolve({ fixtureId: 'SSPSLS19L_leg1_r1_m2' }),
    });
    expect(res.status).toBe(200);

    const updateCalls = sqlCalls.filter((c) => c.query.includes('UPDATE matchups'));
    expect(updateCalls).toHaveLength(5);
    expect(updateCalls.map((c) => c.values[18])).toEqual([1, 2, 3, 4, 5]);
    expect(updateCalls.map((c) => c.values[20])).toEqual([true, true, true, true, true]);
    expect(updateCalls.map((c) => c.values[21])).toEqual([3509, 3510, 3511, 3512, 3513]);
  });
});
