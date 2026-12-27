import { describe, expect, it } from 'vitest';
import { formatFixtureShareText } from '@/lib/tournament/fixture-share';
import {
  calculateTripleThreatFixture,
  formatTripleThreatFixtureCopy,
  getEffectiveMatchScores,
  normalizeResultGoals,
  resolveSideGoalBreakdown,
} from '@/lib/tournament/triple-threat-engine';

describe('triple threat per-match extra goals and sub penalties', () => {
  it('computes effective match scores separating extra goals and sub penalties', () => {
    const eff = getEffectiveMatchScores({
      home_goals: 1,
      away_goals: 2,
      home_extra_goals: 2,
      away_extra_goals: 0,
      home_sub_penalty: 1, // Home subbed -> +1 goal to Away
      away_sub_penalty: 0,
    });

    expect(eff).toEqual({
      playedHome: 1,
      playedAway: 2,
      homeExtra: 2,
      awayExtra: 0,
      homeFromAwaySub: 0,
      awayFromHomeSub: 1,
      effectiveHome: 3, // 1 played + 2 extra
      effectiveAway: 3, // 2 played + 1 sub penalty from home
      hasAdjustment: true,
    });
  });

  it('includes per-match extra goals and sub penalties in Co-op, Duo aggregate, Solo, and Clean Sweep bonus', () => {
    const res = calculateTripleThreatFixture([
      {
        position: 1,
        mode: 'coop',
        home_goals: 1,
        away_goals: 1,
        home_extra_goals: 1, // Co-op becomes 2-1 -> Home win (3-0)
      },
      {
        position: 2,
        mode: 'duo',
        home_goals: 2,
        away_goals: 1,
        home_sub_penalty: 2, // Played Duo = 2-1, Home sub awards +2 to Away -> 2-3 on Leg 1
      },
      {
        position: 3,
        mode: 'duo',
        home_goals: 1,
        away_goals: 1,
        away_sub_penalty: 2, // Away sub awards +2 to Home -> Duo agg becomes (2+1+2)=5 vs (1+1+2)=4 -> Home win (3-0)
      },
      {
        position: 4,
        mode: 'single',
        home_goals: 0,
        away_goals: 1,
        home_extra_goals: 2, // Solo becomes 2-1 -> Home win (3-0) + Clean Sweep!
      },
    ]);

    expect(res.modeResults.coop).toMatchObject({
      played_home_goals: 1,
      played_away_goals: 1,
      home_goals: 2,
      away_goals: 1,
      outcome: 'home_win',
      home_points: 3,
      away_points: 0,
    });

    expect(res.modeResults.duo).toMatchObject({
      played_home_goals: 3,
      played_away_goals: 2,
      home_goals: 5,
      away_goals: 4,
      outcome: 'home_win',
      home_points: 3,
      away_points: 0,
    });

    expect(res.modeResults.single).toMatchObject({
      played_home_goals: 0,
      played_away_goals: 1,
      home_goals: 2,
      away_goals: 1,
      outcome: 'home_win',
      home_points: 3,
      away_points: 0,
    });

    expect(res.home_total_points).toBe(10); // 9 base + 1 clean sweep
    expect(res.away_total_points).toBe(0);
    expect(res.clean_sweep_team).toBe('home');
  });

  it('keeps normalized player/match goals clean for individual stats while normalizing extra goals', () => {
    const normalized = normalizeResultGoals({
      home_player_goals: [2, 1],
      away_player_goals: [1, 1],
      home_extra_goals: '3',
      away_extra_goals: -5,
    });

    expect(normalized).toEqual({
      home_goals: 3,
      away_goals: 2,
      home_player_goals: [2, 1],
      away_player_goals: [1, 1],
      home_extra_goals: 3,
      away_extra_goals: 0,
    });

    const omitedExtras = normalizeResultGoals({ home_goals: 2, away_goals: 1 });
    expect(omitedExtras.home_extra_goals).toBeUndefined();
    expect(omitedExtras.away_extra_goals).toBeUndefined();

    // Sync / individual stats helper only sees played goals
    const matchupRow = {
      home_player_ids: ['p1', 'p2'],
      home_player_names: ['AASHIQ', 'SHINTO'],
      away_player_ids: ['p3', 'p4'],
      away_player_names: ['ABDUL ROUF', 'RIZWAN KP'],
      home_player_goals: [2, 1],
      away_player_goals: [1, 1],
      home_goals: 3,
      away_goals: 2,
      home_extra_goals: 4,
      away_extra_goals: 5,
      home_sub_penalty: 3,
      away_sub_penalty: 2,
    };

    expect(resolveSideGoalBreakdown(matchupRow, 'home')).toEqual({
      players: [
        { id: 'p1', name: 'AASHIQ', goalsScored: 2 },
        { id: 'p2', name: 'SHINTO', goalsScored: 1 },
      ],
      teamGoalsScored: 3,
      teamGoalsConceded: 2,
    });
  });

  it('reflects extra goals and sub penalties in WhatsApp copy totals without altering player goals', () => {
    const text = formatTripleThreatFixtureCopy({
      fixture: {
        id: 'sspsls19_triple_threat_grpC_leg1_r1_m1',
        season_id: 'SSPSLS19',
        round_number: 1,
        home_team_name: 'Sentinels',
        away_team_name: 'Red Hawks FC',
        status: 'completed',
      },
      matchups: [
        {
          position: 1,
          match_mode: 'coop',
          match_duration: 8,
          home_player_names: ['AASHIQ', 'SHINTO'],
          away_player_names: ['ABDUL ROUF', 'RIZWAN KP'],
          home_player_goals: [1, 0],
          away_player_goals: [1, 0],
          home_goals: 1,
          away_goals: 1,
          home_extra_goals: 1,
        },
        {
          position: 2,
          match_mode: 'duo',
          match_duration: 6,
          home_player_name: 'ANSAF PM',
          away_player_name: 'AKHINESH',
          home_goals: 2,
          away_goals: 1,
          home_sub_penalty: 2,
        },
        {
          position: 3,
          match_mode: 'duo',
          match_duration: 8,
          home_player_name: 'NIHAL MK',
          away_player_name: 'RAEES',
          home_goals: 1,
          away_goals: 1,
        },
        {
          position: 4,
          match_mode: 'single',
          match_duration: 6,
          home_player_name: 'SHAMSEAR',
          away_player_name: 'SALI',
          home_goals: 2,
          away_goals: 2,
        },
      ],
    });

    // Player goal parens stay played (1G / 1), while Duo Total & Final Points reflect adjustments
    expect(text).toContain('AASHIQ (1G) & SHINTO (0G) (1)');
    expect(text).toContain('+1 Extra (SENTINELS)');
    expect(text).toContain('+2 Sub -> RED HAWKS FC');
    expect(text).toContain('Total: (3) – (4)');
    expect(text).toContain('🏠 SENTINELS: (4)'); // Co-op 3 + Solo 1
    expect(text).toContain('✈️ RED HAWKS FC: (4)'); // Duo 3 + Solo 1
    expect(text).toContain('🏆 Winner: DRAW');
  });

  it('includes per-match extra goals in standard goal-based WhatsApp share totals and breakdown', () => {
    const text = formatFixtureShareText({
      fixture: {
        id: 'SSPSLS19L_leg1_r9_m4',
        season_id: 'SSPSLS19',
        round_number: 9,
        leg: 'first',
        home_team_name: 'IMMORTALS',
        away_team_name: 'Sentinels',
        scoring_system: 'goals',
        status: 'completed',
        motm_player_name: 'ANSAF PM',
      },
      matchups: [
        { position: 1, home_player_name: 'GOKUL KRISHNA', away_player_name: 'SHINTO', home_goals: 4, away_goals: 1, match_duration: 8 },
        { position: 2, home_player_name: 'MUNEER UMMER', away_player_name: 'ANSAF PM', home_goals: 2, away_goals: 5, match_duration: 8 },
        { position: 3, home_player_name: 'NABEEL', away_player_name: 'SHAMSEAR', home_goals: 2, away_goals: 4, away_extra_goals: 3, match_duration: 6 },
        { position: 4, home_player_name: 'FARSAN', away_player_name: 'AASHIQ', home_goals: 2, away_goals: 2, match_duration: 6 },
        { position: 5, home_player_name: 'NISHAL', away_player_name: 'NIHAL MK', home_goals: 1, away_goals: 4, match_duration: 6 },
      ],
    });

    expect(text).toContain('Total: *11* goals');
    expect(text).toContain('Total: *19* goals');
    expect(text).toContain('Extra/Fine Goals: +3');
    expect(text).toContain('[+3 Extra Sentinels]');
    expect(text).toContain('*SENTINELS WON!*');
  });
});
