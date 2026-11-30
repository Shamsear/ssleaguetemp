export type FixtureActionPhase =
  | 'draft'
  | 'home_fixture'
  | 'fixture_entry'
  | 'result_entry'
  | 'closed';

export interface FixtureActionPermissionsInput {
  phase: FixtureActionPhase;
  fixtureStatus?: string | null;
  hasMatchups: boolean;
  isHomeTeam: boolean;
  isAwayTeam: boolean;
  isAdmin: boolean;
}

export interface FixtureActionPermissions {
  isFixtureClosed: boolean;
  canCreateMatchups: boolean;
  canEditMatchups: boolean;
  canEnterResults: boolean;
}

/**
 * Resolves team/admin matchup & result action visibility across fixture phases:
 * - Matchup creation & editing are allowed for teams before `result_entry` (`home_fixture` / `fixture_entry`).
 * - Once `result_entry` begins, `Edit Matchups` is hidden for teams (substitutions happen in Result Entry)
 *   and both Home & Away teams can enter/edit fixture results.
 */
export function resolveTeamFixtureActionPermissions(
  input: FixtureActionPermissionsInput
): FixtureActionPermissions {
  const { phase, fixtureStatus, hasMatchups, isHomeTeam, isAwayTeam, isAdmin } = input;
  const statusLower = String(fixtureStatus || '').toLowerCase();
  const isFixtureClosed =
    phase === 'closed' ||
    statusLower === 'completed' ||
    statusLower === 'finalized' ||
    statusLower === 'closed';

  const isParticipantOrAdmin = isHomeTeam || isAwayTeam || isAdmin;

  let allowedToCreate = false;
  let allowedToEdit = false;

  if (isAdmin) {
    allowedToCreate = (phase === 'home_fixture' || phase === 'fixture_entry') && !isFixtureClosed;
    allowedToEdit = !isFixtureClosed;
  } else if (!isFixtureClosed) {
    if (phase === 'home_fixture') {
      allowedToCreate = isHomeTeam;
      allowedToEdit = isParticipantOrAdmin;
    } else if (phase === 'fixture_entry') {
      allowedToCreate = isParticipantOrAdmin;
      allowedToEdit = isParticipantOrAdmin;
    }
  }

  return {
    isFixtureClosed,
    canCreateMatchups: allowedToCreate && !hasMatchups,
    canEditMatchups: allowedToEdit && hasMatchups,
    canEnterResults:
      isAdmin || (phase === 'result_entry' && !isFixtureClosed && (isHomeTeam || isAwayTeam)),
  };
}
