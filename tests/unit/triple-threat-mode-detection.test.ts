import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { isTripleThreatMatchMode } from '@/lib/tournament/triple-threat-engine';
import { isTripleThreatFixture } from '@/lib/tournament/fixture-share';

const sqlCalls: Array<{ query: string; values: unknown[] }> = [];

const mockSql = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
  const query = strings.join(' ').replace(/\s+/g, ' ').trim();
  sqlCalls.push({ query, values });

  if (query.includes('FROM fixtures f')) {
    return [{
      id: 'SSPSLS19L_leg1_r1_m5',
      season_id: 'SSPSLS19',
      tournament_id: 'SSPSLS19L',
      round_number: 1,
      home_team_id: 'SSPSLT0022',
      away_team_id: 'SSPSLT0006',
      matchups_created_by: 'user_home',
      scoring_system: 'goals',
      knockout_format: null,
      tournament_type: 'league',
      matchday_format: 'standard',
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

import { PUT as updateMatchups } from '@/app/api/fixtures/[fixtureId]/matchups/route';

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
});
