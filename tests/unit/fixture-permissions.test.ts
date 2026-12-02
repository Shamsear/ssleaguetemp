import { describe, expect, it } from 'vitest';
import {
  resolveFixtureResultStatus,
  resolveTeamFixtureActionPermissions,
} from '@/lib/tournament/fixture-permissions';

describe('resolveTeamFixtureActionPermissions', () => {
  it('hides Edit Matchups and enables Enter Results for Away team in result_entry', () => {
    const res = resolveTeamFixtureActionPermissions({
      phase: 'result_entry',
      fixtureStatus: 'active',
      hasMatchups: true,
      isHomeTeam: false,
      isAwayTeam: true,
      isAdmin: false,
    });

    expect(res).toEqual({
      isFixtureClosed: false,
      canCreateMatchups: false,
      canEditMatchups: false,
      canEnterResults: true,
    });
  });

  it('hides Edit Matchups and enables Enter Results for Home team in result_entry', () => {
    const res = resolveTeamFixtureActionPermissions({
      phase: 'result_entry',
      fixtureStatus: 'scheduled',
      hasMatchups: true,
      isHomeTeam: true,
      isAwayTeam: false,
      isAdmin: false,
    });

    expect(res).toEqual({
      isFixtureClosed: false,
      canCreateMatchups: false,
      canEditMatchups: false,
      canEnterResults: true,
    });
  });

  it('allows Home & Away to edit existing matchups and hides Enter Results during fixture_entry', () => {
    const awayInEntry = resolveTeamFixtureActionPermissions({
      phase: 'fixture_entry',
      fixtureStatus: 'scheduled',
      hasMatchups: true,
      isHomeTeam: false,
      isAwayTeam: true,
      isAdmin: false,
    });

    expect(awayInEntry).toEqual({
      isFixtureClosed: false,
      canCreateMatchups: false,
      canEditMatchups: true,
      canEnterResults: false,
    });
  });

  it('disables team actions when completed or closed, while preserving Admin override', () => {
    const awayCompleted = resolveTeamFixtureActionPermissions({
      phase: 'result_entry',
      fixtureStatus: 'completed',
      hasMatchups: true,
      isHomeTeam: false,
      isAwayTeam: true,
      isAdmin: false,
    });

    expect(awayCompleted).toEqual({
      isFixtureClosed: true,
      canCreateMatchups: false,
      canEditMatchups: false,
      canEnterResults: false,
    });

    const adminResultEntry = resolveTeamFixtureActionPermissions({
      phase: 'result_entry',
      fixtureStatus: 'active',
      hasMatchups: true,
      isHomeTeam: false,
      isAwayTeam: false,
      isAdmin: true,
    });

    expect(adminResultEntry).toEqual({
      isFixtureClosed: false,
      canCreateMatchups: false,
      canEditMatchups: true,
      canEnterResults: true,
    });
  });
});

describe('resolveFixtureResultStatus', () => {
  it('detects draft results saved on scheduled/active fixtures before official submission', () => {
    const res = resolveFixtureResultStatus({
      fixtureStatus: 'scheduled',
      result: null,
      homeScore: 0,
      awayScore: 10,
      matchups: [
        { home_goals: 2, away_goals: 4 },
        { home_goals: 1, away_goals: 0 },
      ],
    });

    expect(res.state).toBe('draft');
    expect(res.shortLabel).toBe('Draft Only');
    expect(res.label).toBe('Saved as Draft (Not Submitted)');
    expect(res.hasAnyScores).toBe(true);
  });

  it('detects submitted official results on completed/closed fixtures', () => {
    const res = resolveFixtureResultStatus({
      fixtureStatus: 'completed',
      result: 'away_win',
      homeScore: 0,
      awayScore: 10,
      matchups: [{ home_goals: 2, away_goals: 4 }],
    });

    expect(res.state).toBe('submitted');
    expect(res.shortLabel).toBe('Submitted');
    expect(res.label).toBe('Result Submitted (Official)');
  });

  it('prioritizes cancelled/null status over 0-0 scores', () => {
    const res = resolveFixtureResultStatus({
      fixtureStatus: 'cancelled',
      result: 'null',
      homeScore: 0,
      awayScore: 0,
      matchups: [{ home_goals: 0, away_goals: 0 }],
    });

    expect(res.state).toBe('cancelled');
    expect(res.shortLabel).toBe('Declared Null');
  });

  it('returns pending when fixture is scheduled without any saved scores', () => {
    const res = resolveFixtureResultStatus({
      fixtureStatus: 'scheduled',
      result: null,
      homeScore: null,
      awayScore: null,
      matchups: [{ home_goals: null, away_goals: null }],
    });

    expect(res.state).toBe('pending');
    expect(res.shortLabel).toBe('Pending');
    expect(res.hasAnyScores).toBe(false);
  });
});
