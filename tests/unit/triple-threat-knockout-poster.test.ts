import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { buildTripleThreatKnockoutBracket } from '@/lib/tournament/triple-threat-engine';

const groupsSample = [
  { name: 'A', standings: [{ pos: 1, team: 'FASAL MUTH ARMY' }, { pos: 2, team: 'FC BARCELONA' }] },
  { name: 'B', standings: [{ pos: 1, team: 'LOS GALACTICOS' }, { pos: 2, team: 'BLACK PANTHERS' }] },
  { name: 'C', standings: [{ pos: 1, team: 'SKILL 555' }, { pos: 2, team: 'RED HAWKS FC' }] },
  { name: 'D', standings: [{ pos: 1, team: 'BLUE STRIKERS' }, { pos: 2, team: 'ANDIMUKK FC' }] },
];

describe('buildTripleThreatKnockoutBracket', () => {
  it('falls back to A1 v D2, B1 v C2, C1 v B2, D1 v A2 projections when no knockout fixtures exist', () => {
    const res = buildTripleThreatKnockoutBracket({
      groups: groupsSample,
      knockoutFixtures: [],
    });

    expect(res.hasActualFixtures).toBe(false);
    expect(res.summaryNote).toBe('Quarter-finals: A1 v D2 · B1 v C2 · C1 v B2 · D1 v A2');
    expect(res.matches.slice(0, 4).map((m) => [m.id, m.home, m.away, m.homeSeed, m.awaySeed, m.homeProjected])).toEqual([
      ['QF1', 'FASAL MUTH ARMY', 'ANDIMUKK FC', 'A1', 'D2', true],
      ['QF2', 'LOS GALACTICOS', 'RED HAWKS FC', 'B1', 'C2', true],
      ['QF3', 'SKILL 555', 'BLACK PANTHERS', 'C1', 'B2', true],
      ['QF4', 'BLUE STRIKERS', 'FC BARCELONA', 'D1', 'A2', true],
    ]);
  });

  it('builds QF1..QF4 and legMatches from actual 2-legged Quarter Finals fixtures and aggregates swapped legs', () => {
    const res = buildTripleThreatKnockoutBracket({
      groups: groupsSample,
      knockoutFixtures: [
        {
          id: 'ko_r7_m1_first',
          roundNumber: 7,
          matchNumber: 1,
          leg: 'first',
          knockoutRound: 'quarter_finals',
          home: 'FASAL MUTH ARMY',
          away: 'ANDIMUKK FC',
          hp: 6,
          ap: 3,
          hb: 0,
          ab: 0,
          status: 'FT',
          done: 1,
          modes: [],
        },
        {
          id: 'ko_r8_m1_second',
          roundNumber: 8,
          matchNumber: 1,
          leg: 'second',
          knockoutRound: 'quarter_finals',
          home: 'ANDIMUKK FC',
          away: 'FASAL MUTH ARMY',
          hp: 6,
          ap: 3,
          hb: 0,
          ab: 0,
          status: 'FT',
          done: 1,
          homePenaltyGoals: 1,
          awayPenaltyGoals: 3,
          modes: [],
        },
        {
          id: 'ko_r7_m2_first',
          roundNumber: 7,
          matchNumber: 2,
          leg: 'first',
          knockoutRound: 'quarter_finals',
          home: 'LOS GALACTICOS',
          away: 'RED HAWKS FC',
          hp: null,
          ap: null,
          hb: 0,
          ab: 0,
          status: 'UPCOMING',
          done: 0,
          modes: [],
        },
        {
          id: 'ko_r8_m2_second',
          roundNumber: 8,
          matchNumber: 2,
          leg: 'second',
          knockoutRound: 'quarter_finals',
          home: 'RED HAWKS FC',
          away: 'LOS GALACTICOS',
          hp: null,
          ap: null,
          hb: 0,
          ab: 0,
          status: 'UPCOMING',
          done: 0,
          modes: [],
        },
      ],
    });

    expect(res.hasActualFixtures).toBe(true);
    const qf1 = res.matches.find((m) => m.id === 'QF1');
    const qf2 = res.matches.find((m) => m.id === 'QF2');

    expect(qf1).toMatchObject({
      home: 'FASAL MUTH ARMY',
      away: 'ANDIMUKK FC',
      homeSeed: 'A1',
      awaySeed: 'D2',
      homeProjected: false,
      awayProjected: false,
      hp: 9,
      ap: 9,
      status: 'FT',
      winner: 'FASAL MUTH ARMY',
      legCount: 2,
    });
    expect(qf2).toMatchObject({
      home: 'LOS GALACTICOS',
      away: 'RED HAWKS FC',
      homeSeed: 'B1',
      awaySeed: 'C2',
      hp: null,
      ap: null,
      status: 'UPCOMING',
      done: 0,
      winner: null,
    });
    expect(res.legMatches.QF_L1).toHaveLength(2);
    expect(res.legMatches.QF_L2).toHaveLength(2);
    expect(res.matches.find((m) => m.id === 'SF1')?.home).toBe('FASAL MUTH ARMY');
  });
});

let dbFixtures: any[] = [];
const mockTourneySql = vi.fn(async (strings: TemplateStringsArray) => {
  const q = strings.join(' ');
  if (q.includes('FROM tournaments')) {
    return [{
      id: 'sspsls19_triple_threat',
      season_id: 'SSPSLS19',
      tournament_name: 'SS Triple Threat Test',
      clean_sweep_bonus: 1,
      points_per_win: 3,
      points_per_draw: 1,
      points_per_loss: 0,
    }];
  }
  if (q.includes('FROM tournament_team_groups')) {
    return [
      { team_id: 'T1', group_name: 'Group A' },
      { team_id: 'T2', group_name: 'Group A' },
      { team_id: 'T3', group_name: 'Group B' },
      { team_id: 'T4', group_name: 'Group B' },
      { team_id: 'T5', group_name: 'Group C' },
      { team_id: 'T6', group_name: 'Group C' },
      { team_id: 'T7', group_name: 'Group D' },
      { team_id: 'T8', group_name: 'Group D' },
    ];
  }
  if (q.includes('FROM teams')) {
    return [
      { id: 'T1', team_id: 'T1', team_name: 'FASAL MUTH ARMY', team_code: 'FMA', owner_name: 'A' },
      { id: 'T2', team_id: 'T2', team_name: 'FC Barcelona', team_code: 'FCB', owner_name: 'B' },
      { id: 'T3', team_id: 'T3', team_name: 'Los Galacticos', team_code: 'LG', owner_name: 'C' },
      { id: 'T4', team_id: 'T4', team_name: 'Black Panthers', team_code: 'BP', owner_name: 'D' },
      { id: 'T5', team_id: 'T5', team_name: 'Skill 555', team_code: 'S55', owner_name: 'E' },
      { id: 'T6', team_id: 'T6', team_name: 'Red Hawks FC', team_code: 'RHF', owner_name: 'F' },
      { id: 'T7', team_id: 'T7', team_name: 'Blue Strikers', team_code: 'BS', owner_name: 'G' },
      { id: 'T8', team_id: 'T8', team_name: 'ANDIMUKK FC', team_code: 'AND', owner_name: 'H' },
    ];
  }
  if (q.includes('FROM managers')) return [];
  if (q.includes('FROM fixtures')) return dbFixtures;
  if (q.includes('FROM matchups')) return [];
  return [];
});

vi.mock('@/lib/neon/tournament-config', () => ({
  getTournamentDb: () => mockTourneySql,
}));

vi.mock('@neondatabase/serverless', () => ({
  neon: () => mockTourneySql,
}));

import { GET as getTripleThreatData } from '@/app/api/tournaments/[id]/triple-threat-data/route';

describe('triple-threat-data route knockout integration', () => {
  beforeEach(() => {
    mockTourneySql.mockClear();
    dbFixtures = [
      {
        id: 'grpA_r1_m1',
        round_number: 1,
        match_number: 1,
        group_name: 'A',
        knockout_round: null,
        home_team_id: 'T1',
        home_team_name: 'FASAL MUTH ARMY',
        away_team_id: 'T2',
        away_team_name: 'FC Barcelona',
        status: 'completed',
        home_points_earned: 6,
        away_points_earned: 3,
      },
      {
        id: 'ko_r7_m1_first',
        round_number: 7,
        match_number: 1,
        leg: 'first',
        group_name: null,
        knockout_round: 'quarter_finals',
        home_team_id: 'T1',
        home_team_name: 'FASAL MUTH ARMY',
        away_team_id: 'T8',
        away_team_name: 'ANDIMUKK FC',
        status: 'scheduled',
        home_points_earned: null,
        away_points_earned: null,
      },
      {
        id: 'ko_r8_m1_second',
        round_number: 8,
        match_number: 1,
        leg: 'second',
        group_name: null,
        knockout_round: 'quarter_finals',
        home_team_id: 'T8',
        home_team_name: 'ANDIMUKK FC',
        away_team_id: 'T1',
        away_team_name: 'FASAL MUTH ARMY',
        status: 'scheduled',
        home_points_earned: null,
        away_points_earned: null,
      },
    ];
  });

  it('keeps knockout fixtures out of group matchdays and builds QF from live fixtures', async () => {
    const req = new NextRequest('http://localhost/api/tournaments/sspsls19_triple_threat/triple-threat-data');
    const res = await getTripleThreatData(req, {
      params: Promise.resolve({ id: 'sspsls19_triple_threat' }),
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.matchdays).toEqual([1]);
    expect(json.data.matches).toHaveLength(1);
    expect(json.data.meta.stage).toBe('KNOCKOUT STAGE');
    expect(json.data.knockout.hasActualFixtures).toBe(true);
    expect(json.data.knockout.matches[0]).toMatchObject({
      id: 'QF1',
      home: 'FASAL MUTH ARMY',
      away: 'ANDIMUKK FC',
      homeProjected: false,
      awayProjected: false,
      status: 'UPCOMING',
    });
    expect(json.data.knockout.legMatches.QF_L1).toHaveLength(1);
    expect(json.data.knockout.legMatches.QF_L2).toHaveLength(1);
  });
});
