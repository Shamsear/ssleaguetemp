import { describe, expect, it } from 'vitest';
import {
  formatSignedNumber,
  getMatchdayDisplayValues,
  groupMatchdayStatsByTournament,
  MatchdayStatEntry,
  sumMatchdayPoints,
} from '@/lib/utils/matchday-breakdown';

describe('matchday-breakdown helpers', () => {
  it('groups mixed Overall matches by tournament and computes non-null subtotals', () => {
    const matches: MatchdayStatEntry[] = [
      {
        matchday: 1,
        fixture_id: 'f1',
        tournament_id: 'SSPSLS19L',
        tournament_name: 'SS League S19',
        player_side: 'home',
        home_team_name: 'Alpha',
        away_team_name: 'Beta',
        home_player_name: 'P1',
        away_player_name: 'P2',
        goals_scored: 3,
        goals_conceded: 1,
        goal_difference: 2,
        points: 6,
        was_substitute: false,
      },
      {
        matchday: 2,
        fixture_id: 'f2',
        tournament_id: 'SSPSLS19L',
        tournament_name: 'SS League S19',
        player_side: 'away',
        home_team_name: 'Gamma',
        away_team_name: 'Alpha',
        home_player_name: 'P3',
        away_player_name: 'P1',
        goals_scored: 0,
        goals_conceded: 0,
        goal_difference: 0,
        points: 99,
        was_substitute: false,
        is_null: true,
      },
      {
        matchday: 1,
        fixture_id: 'f3',
        tournament_id: 'sspsls19_triple_threat',
        tournament_name: 'Triple Threat S19',
        match_mode: 'coop',
        is_coop: true,
        player_side: 'away',
        home_team_name: 'Delta',
        away_team_name: 'Alpha',
        home_player_name: 'P4 & P5',
        away_player_name: 'P1 & P6',
        goals_scored: 0,
        goals_conceded: 0,
        goal_difference: 0,
        team_goals_scored: 1,
        team_goals_conceded: 0,
        team_goal_difference: 1,
        points: 6.5,
        was_substitute: false,
      },
    ];

    const groups = groupMatchdayStatsByTournament(matches);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      tournamentId: 'SSPSLS19L',
      tournamentName: 'SS League S19',
      totalPoints: 6,
      validMatchesCount: 1,
    });
    expect(groups[1]).toMatchObject({
      tournamentId: 'sspsls19_triple_threat',
      tournamentName: 'Triple Threat S19',
      totalPoints: 6.5,
      validMatchesCount: 1,
    });
    expect(sumMatchdayPoints(matches)).toBe(12.5);
  });

  it('keeps home-vs-away scoreline orientation consistent for away players and uses team goals in Co-op', () => {
    const awayCoopMatch: MatchdayStatEntry = {
      matchday: 2,
      fixture_id: 'sspsls19_triple_threat_grpC_leg1_r2_m1',
      match_mode: 'coop',
      is_coop: true,
      player_side: 'away',
      home_team_name: 'Home Team',
      away_team_name: 'Away Team',
      home_player_name: 'RIZWAN KP & Abdul Rouf',
      away_player_name: 'AL AMEEN & SAFVAN',
      goals_scored: 0,
      goals_conceded: 0,
      goal_difference: 0,
      team_goals_scored: 1,
      team_goals_conceded: 0,
      team_goal_difference: 1,
      points: 6.5,
      was_substitute: false,
    };

    expect(getMatchdayDisplayValues(awayCoopMatch)).toEqual({
      homeGoals: 0,
      awayGoals: 1,
      goalDifference: 1,
      isCoop: true,
      isNull: false,
    });

    const awaySingleLoss: MatchdayStatEntry = {
      matchday: 3,
      fixture_id: 'SSPSLS19L_leg1_r3_m1',
      player_side: 'away',
      home_team_name: 'Home Team',
      away_team_name: 'Away Team',
      home_player_name: 'Home Player',
      away_player_name: 'Away Player',
      goals_scored: 1,
      goals_conceded: 4,
      goal_difference: -3,
      points: -5,
      was_substitute: true,
    };

    expect(getMatchdayDisplayValues(awaySingleLoss)).toEqual({
      homeGoals: 4,
      awayGoals: 1,
      goalDifference: -3,
      isCoop: false,
      isNull: false,
    });
    expect(formatSignedNumber(6.5)).toBe('+6.5');
    expect(formatSignedNumber(-3)).toBe('-3');
    expect(formatSignedNumber(0)).toBe('0');
  });
});
