export interface MotmMatchupLike {
  home_player_id?: string | null;
  home_player_name?: string | null;
  home_player_ids?: string[] | null;
  home_player_names?: string[] | null;
  away_player_id?: string | null;
  away_player_name?: string | null;
  away_player_ids?: string[] | null;
  away_player_names?: string[] | null;
}

export interface MotmSidePlayer {
  id: string;
  name: string;
  playerIdx: number;
}

export interface MotmCandidate extends MotmSidePlayer {
  matchupIndex: number;
}

export interface MotmUpdateInput {
  motm_player_id?: string | null;
  motm_player_name?: string | null;
  existing_motm_player_id?: string | null;
  existing_motm_player_name?: string | null;
}

export interface ResolvedMotmUpdate {
  hasMotmUpdate: boolean;
  motm_player_id: string | null;
  motm_player_name: string | null;
}

function normalizePlayerId(id?: string | null): string {
  return typeof id === 'string' ? id.trim() : '';
}

/**
 * Extracts normalized players for one side of a matchup, supporting both
 * scalar 1v1 fields and Co-op 2v2 array fields.
 */
export function getMatchupSidePlayers(
  matchup: MotmMatchupLike,
  side: 'home' | 'away'
): MotmSidePlayer[] {
  const ids = side === 'home' ? matchup.home_player_ids : matchup.away_player_ids;
  const names = side === 'home' ? matchup.home_player_names : matchup.away_player_names;
  const scalarId = side === 'home' ? matchup.home_player_id : matchup.away_player_id;
  const scalarName = side === 'home' ? matchup.home_player_name : matchup.away_player_name;

  if (Array.isArray(ids) && ids.length > 0) {
    const players: MotmSidePlayer[] = [];
    ids.forEach((rawId, pIdx) => {
      const id = normalizePlayerId(rawId);
      if (!id) return;
      const name = (Array.isArray(names) ? names[pIdx] : undefined) || scalarName || id;
      players.push({ id, name, playerIdx: pIdx });
    });
    return players;
  }

  const singleId = normalizePlayerId(scalarId);
  if (!singleId) return [];
  return [{ id: singleId, name: scalarName || singleId, playerIdx: 0 }];
}

/**
 * Builds MOTM candidate entries across all matchups for either side.
 */
export function buildMotmCandidates(
  matchups: MotmMatchupLike[],
  side: 'home' | 'away'
): MotmCandidate[] {
  const candidates: MotmCandidate[] = [];
  matchups.forEach((matchup, matchupIndex) => {
    getMatchupSidePlayers(matchup, side).forEach((player) => {
      candidates.push({ ...player, matchupIndex });
    });
  });
  return candidates;
}

/**
 * Resolves a selected MOTM player's display name from fixture matchups,
 * including Co-op 2v2 rosters.
 */
export function resolveMotmPlayerName(
  matchups: MotmMatchupLike[],
  motmPlayerId?: string | null
): string | null {
  const targetId = normalizePlayerId(motmPlayerId);
  if (!targetId) return null;

  for (const matchup of matchups) {
    for (const side of ['home', 'away'] as const) {
      const match = getMatchupSidePlayers(matchup, side).find((p) => p.id === targetId);
      if (match) return match.name || null;
    }
  }
  return null;
}

/**
 * Determines which side (home/away) and normalized ID matches the saved MOTM
 * award across scalar and Co-op matchups.
 */
export function findMotmDisplayInfo(
  matchups: MotmMatchupLike[],
  motmPlayerId?: string | null,
  motmPlayerName?: string | null
): { isHome: boolean; matchedId: string | null } {
  const targetId = normalizePlayerId(motmPlayerId);
  const targetName = typeof motmPlayerName === 'string' ? motmPlayerName.trim().toLowerCase() : '';

  for (const matchup of matchups) {
    for (const side of ['home', 'away'] as const) {
      const match = getMatchupSidePlayers(matchup, side).find(
        (p) =>
          (targetId && p.id === targetId) ||
          (targetName && p.name.trim().toLowerCase() === targetName)
      );
      if (match) {
        return { isHome: side === 'home', matchedId: match.id };
      }
    }
  }

  return { isHome: false, matchedId: targetId || null };
}

/**
 * Resolves partial-update-safe MOTM fields for fixture PATCH routes so omitted
 * MOTM fields preserve existing database values instead of clearing them.
 */
export function resolveMotmUpdatePayload(input: MotmUpdateInput): ResolvedMotmUpdate {
  const hasMotmUpdate = input.motm_player_id !== undefined;
  if (hasMotmUpdate) {
    const normalizedId = normalizePlayerId(input.motm_player_id) || null;
    const normalizedName = normalizedId
      ? input.motm_player_name !== undefined
        ? input.motm_player_name
          ? String(input.motm_player_name)
          : null
        : input.existing_motm_player_name || null
      : null;

    return {
      hasMotmUpdate: true,
      motm_player_id: normalizedId,
      motm_player_name: normalizedName,
    };
  }

  const preservedId = input.existing_motm_player_id || null;
  const resolvedName =
    input.motm_player_name !== undefined
      ? input.motm_player_name
        ? String(input.motm_player_name)
        : null
      : input.existing_motm_player_name || null;

  return {
    hasMotmUpdate: false,
    motm_player_id: preservedId,
    motm_player_name: resolvedName,
  };
}
