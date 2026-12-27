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
 * - Matchup creation is allowed for teams before `result_entry` (`home_fixture` / `fixture_entry`).
 * - Matchup editing is allowed for participating teams before the fixture is closed (`home_fixture`, `fixture_entry`, `result_entry`).
 * - During `result_entry`, both Home & Away teams can enter/edit fixture results.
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
    } else if (phase === 'result_entry') {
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

export type FixtureResultState = 'submitted' | 'draft' | 'cancelled' | 'pending';

export interface FixtureResultStatusInput {
  fixtureStatus?: string | null;
  result?: string | null;
  homeScore?: number | null;
  awayScore?: number | null;
  matchups?: Array<{
    home_goals?: number | null;
    away_goals?: number | null;
  }>;
}

export interface FixtureResultStatusInfo {
  state: FixtureResultState;
  shortLabel: string;
  label: string;
  description: string;
  hasAnyScores: boolean;
}

/**
 * Distinguishes officially submitted results (`completed`/`finalized`/`closed`) from
 * unsubmitted draft results saved via `draft-results` (`scheduled`/`active` with saved scores),
 * cancelled/null fixtures, and unscored pending fixtures.
 */
export function resolveFixtureResultStatus(
  input: FixtureResultStatusInput
): FixtureResultStatusInfo {
  const statusLower = String(input.fixtureStatus || '').toLowerCase();
  const resultLower = String(input.result || '').toLowerCase();

  const isCancelled = statusLower === 'cancelled' || resultLower === 'null';
  const isSubmitted = ['completed', 'finalized', 'closed'].includes(statusLower);
  const hasMatchupScores =
    Array.isArray(input.matchups) &&
    input.matchups.some(
      (m) =>
        m.home_goals !== null &&
        m.home_goals !== undefined &&
        m.away_goals !== null &&
        m.away_goals !== undefined
    );
  const hasFixtureScores =
    input.homeScore !== null &&
    input.homeScore !== undefined &&
    input.awayScore !== null &&
    input.awayScore !== undefined;
  const hasAnyScores = hasMatchupScores || hasFixtureScores;

  if (isCancelled) {
    return {
      state: 'cancelled',
      shortLabel: 'Declared Null',
      label: 'Declared Null / Cancelled',
      description: 'This match has been declared null / cancelled.',
      hasAnyScores,
    };
  }

  if (isSubmitted) {
    return {
      state: 'submitted',
      shortLabel: 'Submitted',
      label: 'Result Submitted (Official)',
      description: 'Final result has been submitted and counted in the points table.',
      hasAnyScores,
    };
  }

  if (hasAnyScores) {
    return {
      state: 'draft',
      shortLabel: 'Draft Only',
      label: 'Saved as Draft (Not Submitted)',
      description:
        'Scores are saved as a draft only and are NOT counted in the points table yet. Select Man of the Match and click Save Results to submit.',
      hasAnyScores,
    };
  }

  return {
    state: 'pending',
    shortLabel: 'Pending',
    label: 'Awaiting Result',
    description: 'Match scores have not been entered yet.',
    hasAnyScores: false,
  };
}
