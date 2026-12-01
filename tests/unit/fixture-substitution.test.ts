import { describe, expect, it } from 'vitest';
import {
  buildSubstitutedMatchups,
  calculateSubstitutionPenalty,
  getSubstitutionCandidatePlayers,
} from '@/lib/tournament/fixture-substitution';

interface TestMatchup {
  position: number;
  match_mode: string;
  home_player_id: string;
  home_player_name: string;
  home_player_ids: string[];
  home_player_names: string[];
  away_player_id: string;
  away_player_name: string;
  away_player_ids: string[];
  away_player_names: string[];
  home_original_player_id?: string;
  home_original_player_name?: string;
  home_substituted?: boolean;
  home_sub_penalty?: number;
}

const ttMatchups: TestMatchup[] = [
  {
    position: 1,
    match_mode: 'coop',
    home_player_id: 'p1',
    home_player_name: 'SHAMSEAR & SHINTO',
    home_player_ids: ['p1', 'p2'],
    home_player_names: ['SHAMSEAR', 'SHINTO'],
    away_player_id: 'a1',
    away_player_name: 'RAHUL KK & FREDDY',
    away_player_ids: ['a1', 'a2'],
    away_player_names: ['RAHUL KK', 'FREDDY'],
  },
  {
    position: 2,
    match_mode: 'duo',
    home_player_id: 'p3',
    home_player_name: 'AASHIQ',
    home_player_ids: ['p3'],
    home_player_names: ['AASHIQ'],
    away_player_id: 'a3',
    away_player_name: 'AL AMEEN',
    away_player_ids: ['a3'],
    away_player_names: ['AL AMEEN'],
  },
  {
    position: 3,
    match_mode: 'duo',
    home_player_id: 'p4',
    home_player_name: 'ANSAF PM',
    home_player_ids: ['p4'],
    home_player_names: ['ANSAF PM'],
    away_player_id: 'a4',
    away_player_name: 'SAFAR',
    away_player_ids: ['a4'],
    away_player_names: ['SAFAR'],
  },
  {
    position: 4,
    match_mode: 'single',
    home_player_id: 'p5',
    home_player_name: 'NIHAL MK',
    home_player_ids: ['p5'],
    home_player_names: ['NIHAL MK'],
    away_player_id: 'a5',
    away_player_name: 'SAFVAN',
    away_player_ids: ['a5'],
    away_player_names: ['SAFVAN'],
  },
];

const home5Squad = [
  { player_id: 'p1', player_name: 'SHAMSEAR', category: 'BLUE' },
  { player_id: 'p2', player_name: 'SHINTO', category: 'WHITE' },
  { player_id: 'p3', player_name: 'AASHIQ', category: 'RED' },
  { player_id: 'p4', player_name: 'ANSAF PM', category: 'BLACK' },
  { player_id: 'p5', player_name: 'NIHAL MK', category: 'RED' },
];

describe('fixture-substitution helpers', () => {
  it('lists all other teammates for a 5-player Triple Threat squad while excluding players on the target side', () => {
    const duoCandidates = getSubstitutionCandidatePlayers({
      matchups: ttMatchups,
      targetMatchupIndex: 1,
      side: 'home',
      squadPlayers: home5Squad,
      isTripleThreat: true,
    });

    expect(duoCandidates.map((c) => c.player_id)).not.toContain('p3');
    expect(duoCandidates.map((c) => c.player_id)).toEqual(
      expect.arrayContaining(['p1', 'p2', 'p4', 'p5'])
    );
    expect(duoCandidates.find((c) => c.player_id === 'p5')?.assignedModeLabel).toBe('SINGLE (1v1)');
  });

  it('excludes Co-op partner from the same 2v2 match and sorts bench players ahead of active teammates', () => {
    const sixPlayerSquad = [
      ...home5Squad,
      { player_id: 'p6', player_name: 'BENCH PLAYER', category: 'WHITE' },
    ];

    const coopCandidates = getSubstitutionCandidatePlayers({
      matchups: ttMatchups,
      targetMatchupIndex: 0,
      side: 'home',
      squadPlayers: sixPlayerSquad,
      isTripleThreat: true,
    });

    expect(coopCandidates.map((c) => c.player_id)).not.toContain('p1');
    expect(coopCandidates.map((c) => c.player_id)).not.toContain('p2');
    expect(coopCandidates[0].player_id).toBe('p6');
    expect(coopCandidates[0].assignedModeLabel).toBeNull();
  });

  it('computes category substitution penalty accurately for higher-tier replacements', () => {
    expect(calculateSubstitutionPenalty('WHITE', 'WHITE')).toBe(2);
    expect(calculateSubstitutionPenalty('RED', 'BLUE')).toBe(2);
    expect(calculateSubstitutionPenalty('BLACK', 'RED')).toBe(3);
    expect(calculateSubstitutionPenalty('WHITE', 'RED')).toBe(5);
  });

  it('updates Co-op slot arrays, scalar display name, substitution flags, and penalty', () => {
    const { nextMatchups, replacedPlayerName, totalPenalty } = buildSubstitutedMatchups({
      matchups: ttMatchups,
      matchupIndex: 0,
      side: 'home',
      slotIndex: 1,
      newPlayer: { player_id: 'p5', player_name: 'NIHAL MK' },
      penaltyGoals: 3,
    });

    expect(replacedPlayerName).toBe('SHINTO');
    expect(totalPenalty).toBe(3);
    expect(nextMatchups[0].home_player_ids).toEqual(['p1', 'p5']);
    expect(nextMatchups[0].home_player_names).toEqual(['SHAMSEAR', 'NIHAL MK']);
    expect(nextMatchups[0].home_player_name).toBe('SHAMSEAR & NIHAL MK');
    expect(nextMatchups[0].home_original_player_id).toBe('p2');
    expect(nextMatchups[0].home_original_player_name).toBe('SHINTO');
    expect(nextMatchups[0].home_substituted).toBe(true);
    expect(nextMatchups[0].home_sub_penalty).toBe(3);
  });
});
