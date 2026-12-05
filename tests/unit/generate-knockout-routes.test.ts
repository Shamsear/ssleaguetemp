import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const executedQueries: Array<{ sql: string; values: unknown[] }> = [];
let mockTournamentRow: Record<string, unknown> = {
  id: 'sspsls19_triple_threat',
  season_id: 'SSPSLS19',
  tournament_name: 'SS Triple Threat Test',
  tournament_type: 'triple_threat',
  matchday_format: 'triple_threat',
  has_group_stage: true,
  has_knockout_stage: true,
  number_of_groups: 4,
  teams_advancing_per_group: 2,
  playoff_teams: 4,
};
let mockQualifiers: Array<Record<string, unknown>> = [];

const mockSql = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
  const query = strings.join(' ').replace(/\s+/g, ' ').trim();
  executedQueries.push({ sql: query, values });

  if (query.includes('FROM tournaments')) {
    if (query.includes('matchday_format') && !query.includes('tournament_settings')) {
      throw new Error('column "matchday_format" does not exist');
    }
    return [mockTournamentRow];
  }

  if (query.includes('DISTINCT knockout_round')) {
    return [];
  }

  if (query.includes('FROM teamstats')) {
    return mockQualifiers;
  }

  if (query.includes('MAX(round_number)')) {
    return [{ max_round: 6 }];
  }

  if (query.includes('INSERT INTO fixtures')) {
    const colsSection = query.split('VALUES')[0];
    if (colsSection.includes(':')) {
      throw new Error(`Invalid SQL column list: ${colsSection}`);
    }
    return [{ id: values[0] }];
  }

  if (query.includes('INSERT INTO round_deadlines')) {
    return [];
  }

  return [];
});

vi.mock('@/lib/neon/tournament-config', () => ({
  getTournamentDb: () => mockSql,
}));

import { POST as generateKnockoutRound } from '@/app/api/tournaments/[id]/generate-knockout-round/route';
import { POST as generateKnockout } from '@/app/api/tournaments/[id]/generate-knockout/route';

describe('knockout generation routes', () => {
  beforeEach(() => {
    executedQueries.length = 0;
    mockSql.mockClear();
    mockQualifiers = [];
  });

  it('generate-knockout-round joins tournament_settings for matchday_format and creates Triple Threat fixtures', async () => {
    const teams = Array.from({ length: 8 }, (_, idx) => ({
      team_id: `SSPSLT000${idx + 1}`,
      team_name: `Team ${idx + 1}`,
      seed: idx + 1,
    }));

    const req = new NextRequest('http://localhost/api/tournaments/sspsls19_triple_threat/generate-knockout-round', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        knockout_round: 'quarter_finals',
        round_number: 7,
        num_teams: 8,
        knockout_format: 'triple_threat',
        scoring_system: 'triple_threat',
        matchup_mode: 'manual',
        pairing_method: 'standard',
        teams,
        start_date: '2026-12-05',
      }),
    });

    const res = await generateKnockoutRound(req, {
      params: Promise.resolve({ id: 'sspsls19_triple_threat' }),
    });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.fixtures_created).toBe(4);

    const tournamentQuery = executedQueries.find(q => q.sql.includes('FROM tournaments'));
    expect(tournamentQuery?.sql).toContain('LEFT JOIN tournament_settings ts ON t.id = ts.tournament_id');
    expect(tournamentQuery?.sql).toContain('ts.matchday_format');

    const fixtureInserts = executedQueries.filter(q => q.sql.includes('INSERT INTO fixtures'));
    expect(fixtureInserts).toHaveLength(4);
    expect(fixtureInserts[0].values[0]).toBe('sspsls19_triple_threat_ko_r7_m1_first');
    expect(fixtureInserts[0].values[10]).toBe('triple_threat');
    expect(fixtureInserts[0].values[11]).toBe('triple_threat');
    expect(fixtureInserts[0].values[13]).toBe('first');
  });

  it('generate-knockout joins tournament_settings, supplies fixture id and string legs, and returns fixtures_created', async () => {
    mockQualifiers = [
      { team_id: 'T1', team_name: 'Team 1', group_name: 'A', group_position: 1 },
      { team_id: 'T2', team_name: 'Team 2', group_name: 'A', group_position: 2 },
      { team_id: 'T3', team_name: 'Team 3', group_name: 'B', group_position: 1 },
      { team_id: 'T4', team_name: 'Team 4', group_name: 'B', group_position: 2 },
    ];

    const req = new NextRequest('http://localhost/api/tournaments/sspsls19_triple_threat/generate-knockout', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        pairing_method: 'bracket',
        is_two_legged: true,
        knockout_format: 'triple_threat',
        scoring_system: 'triple_threat',
        start_date: '2026-12-05',
      }),
    });

    const res = await generateKnockout(req, {
      params: Promise.resolve({ id: 'sspsls19_triple_threat' }),
    });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.success).toBe(true);
    expect(data.fixtures_created).toBe(4);
    expect(data.knockout_structure.fixtures_created).toBe(4);

    const tournamentQuery = executedQueries.find(q => q.sql.includes('FROM tournaments'));
    expect(tournamentQuery?.sql).toContain('LEFT JOIN tournament_settings ts ON t.id = ts.tournament_id');
    expect(tournamentQuery?.sql).toContain('ts.matchday_format');

    const fixtureInserts = executedQueries.filter(q => q.sql.includes('INSERT INTO fixtures'));
    expect(fixtureInserts).toHaveLength(4);
    expect(fixtureInserts.map(q => q.values[0])).toEqual([
      'sspsls19_triple_threat_ko_r7_m1_first',
      'sspsls19_triple_threat_ko_r7_m1_second',
      'sspsls19_triple_threat_ko_r7_m2_first',
      'sspsls19_triple_threat_ko_r7_m2_second',
    ]);
    expect(fixtureInserts.map(q => q.values[9])).toEqual(['first', 'second', 'first', 'second']);
  });
});
