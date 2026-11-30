import { describe, expect, it } from 'vitest';
import { resolveTeamFixtureActionPermissions } from '@/lib/tournament/fixture-permissions';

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
