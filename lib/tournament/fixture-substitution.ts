import { getTripleThreatModeDisplay } from '@/lib/tournament/triple-threat-engine';

export interface SubstitutionPlayerInfo {
  player_id: string;
  player_name: string;
  category?: string;
  photo_url?: string | null;
  photo_position_x_circle?: number | null;
  photo_position_y_circle?: number | null;
  photo_scale_circle?: number | null;
}

export interface SubstitutionCandidate extends SubstitutionPlayerInfo {
  assignedModeLabel: string | null;
}

const PENALTY_RANK_RULES: Array<[string[], number]> = [
  [['1st', 'red', 'r', 'tier 1', 't1', 'icon', 'legend', 'marquee'], 1],
  [['2nd', 'black', 'bk', 'blk', 'tier 2', 't2', 'classic', 'gold'], 2],
  [['3rd', 'blue', 'b', 'tier 3', 't3', 'silver'], 3],
  [['4th', 'white', 'w', 'tier 4', 't4', 'bronze'], 4],
];

export function getSubstitutionCategoryPriority(category?: string | null): number {
  if (!category) return 99;
  const cat = category.toLowerCase().trim();
  for (const [tokens, rank] of PENALTY_RANK_RULES) {
    if (tokens.some((tok) => (tok.length <= 2 ? cat === tok : cat.includes(tok)))) {
      return rank;
    }
  }
  if (
    cat.includes('uncapped') ||
    cat.includes('local') ||
    cat.includes('base') ||
    cat.includes('realplayer')
  ) {
    return 5;
  }
  return 10;
}

export function getSubstitutionCategoryBadgeClass(category?: string | null): string {
  if (!category) return 'bg-slate-100 text-slate-700 border-slate-200';
  const cat = category.toLowerCase().trim();
  if (cat.includes('red') || cat === 'r') {
    return 'bg-red-100 text-red-800 border-red-300 font-extrabold';
  }
  if (cat.includes('black') || cat === 'bk' || cat === 'blk') {
    return 'bg-slate-900 text-white border-slate-700 font-extrabold';
  }
  if (cat.includes('blue') || cat === 'b') {
    return 'bg-blue-100 text-blue-800 border-blue-200 font-bold';
  }
  if (cat.includes('white') || cat === 'w') {
    return 'bg-slate-100 text-slate-700 border-slate-300 font-semibold';
  }
  return 'bg-blue-100 text-blue-800 border-blue-200';
}

export function getSidePlayerEntries(
  matchup: any,
  side: 'home' | 'away'
): { ids: string[]; names: string[] } {
  const isHome = side === 'home';
  const rawIds = isHome ? matchup?.home_player_ids : matchup?.away_player_ids;
  const rawNames = isHome ? matchup?.home_player_names : matchup?.away_player_names;
  const scalarId = String((isHome ? matchup?.home_player_id : matchup?.away_player_id) || '').trim();
  const scalarName = String((isHome ? matchup?.home_player_name : matchup?.away_player_name) || '').trim();

  const ids: string[] =
    Array.isArray(rawIds) && rawIds.length > 0
      ? rawIds.map((v: any) => String(v || '').trim()).filter(Boolean)
      : scalarId
        ? [scalarId]
        : [];

  let names: string[] =
    Array.isArray(rawNames) && rawNames.length > 0
      ? rawNames.map((v: any) => String(v || '').trim()).filter(Boolean)
      : scalarName
        ? [scalarName]
        : [];

  if (names.length === 1 && ids.length > 1 && names[0].includes('&')) {
    names = names[0]
      .split(/\s*&\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  return { ids, names };
}

/**
 * Default penalty is 2 goals awarded to opponent, increasing by (outTier - inTier)
 * when a stronger-tier player replaces a weaker-tier player.
 */
export function calculateSubstitutionPenalty(
  outCategory?: string | null,
  inCategory?: string | null
): number {
  const pOut = getSubstitutionCategoryPriority(outCategory);
  const pIn = getSubstitutionCategoryPriority(inCategory);
  if (pOut >= 1 && pOut <= 4 && pIn >= 1 && pIn <= 4 && pIn < pOut) {
    return 2 + (pOut - pIn);
  }
  return 2;
}

/**
 * Resolves selectable replacement players for a substitution modal.
 * Only excludes players already playing on the same side of the target matchup
 * (the player subbed out and, for Co-op 2v2, their teammate in that same match).
 * Teammates playing in other matches remain selectable (after bench players) and
 * carry their current match label so 5-player Triple Threat teams can sub smoothly.
 */
export function getSubstitutionCandidatePlayers(params: {
  matchups: any[];
  targetMatchupIndex: number;
  side: 'home' | 'away';
  squadPlayers: SubstitutionPlayerInfo[];
  isTripleThreat: boolean;
}): SubstitutionCandidate[] {
  const { matchups, targetMatchupIndex, side, squadPlayers, isTripleThreat } = params;
  const targetMatchup = matchups[targetMatchupIndex];
  if (!targetMatchup) return [];

  const sameMatchSide = getSidePlayerEntries(targetMatchup, side);
  const sameMatchIds = new Set(sameMatchSide.ids.map((id) => String(id).trim()).filter(Boolean));

  const candidateMap = new Map<string, SubstitutionPlayerInfo>();
  squadPlayers.forEach((p) => {
    const pid = String(p?.player_id || '').trim();
    if (!pid) return;
    candidateMap.set(pid, {
      ...p,
      player_id: pid,
      player_name: String(p.player_name || (p as any).name || pid).trim(),
    });
  });

  const assignedLabelById = new Map<string, string>();
  matchups.forEach((m, idx) => {
    const sideEntries = getSidePlayerEntries(m, side);
    const matchLabel = isTripleThreat
      ? getTripleThreatModeDisplay(matchups, m).title
      : `Match #${m.position}`;

    sideEntries.ids.forEach((pid, pIdx) => {
      if (!pid) return;
      if (!candidateMap.has(pid)) {
        candidateMap.set(pid, {
          player_id: pid,
          player_name: sideEntries.names[pIdx] || pid,
        });
      }
      if (idx !== targetMatchupIndex && !assignedLabelById.has(pid)) {
        assignedLabelById.set(pid, matchLabel);
      }
    });
  });

  const candidates: SubstitutionCandidate[] = [];
  candidateMap.forEach((player, pid) => {
    if (sameMatchIds.has(pid)) return;
    candidates.push({
      ...player,
      assignedModeLabel: assignedLabelById.get(pid) || null,
    });
  });

  candidates.sort((a, b) => {
    const aBench = a.assignedModeLabel === null ? 0 : 1;
    const bBench = b.assignedModeLabel === null ? 0 : 1;
    if (aBench !== bBench) return aBench - bBench;
    const pA = getSubstitutionCategoryPriority(a.category);
    const pB = getSubstitutionCategoryPriority(b.category);
    if (pA !== pB) return pA - pB;
    return a.player_name.localeCompare(b.player_name);
  });

  return candidates;
}

/**
 * Produces an updated matchups array after substituting one slot on `side`.
 * Works for 1v1 matches as well as Co-op 2v2 arrays (`home_player_ids` / `away_player_ids`).
 */
export function buildSubstitutedMatchups<T extends Record<string, any>>(params: {
  matchups: T[];
  matchupIndex: number;
  side: 'home' | 'away';
  slotIndex: number;
  newPlayer: { player_id: string; player_name: string };
  penaltyGoals: number;
}): { nextMatchups: T[]; replacedPlayerName: string; totalPenalty: number } {
  const { matchups, matchupIndex, side, slotIndex, newPlayer, penaltyGoals } = params;
  const target = matchups[matchupIndex];
  const isHome = side === 'home';
  const sideEntries = getSidePlayerEntries(target, side);
  const targetSlot = Math.min(Math.max(0, slotIndex), Math.max(0, sideEntries.ids.length - 1));

  const currentPlayerId =
    sideEntries.ids[targetSlot] || String((isHome ? target.home_player_id : target.away_player_id) || '');
  const currentPlayerName =
    sideEntries.names[targetSlot] || String((isHome ? target.home_player_name : target.away_player_name) || '');

  const nextIds = sideEntries.ids.length > 0 ? [...sideEntries.ids] : [newPlayer.player_id];
  const nextNames = sideEntries.names.length > 0 ? [...sideEntries.names] : [newPlayer.player_name];
  nextIds[targetSlot] = newPlayer.player_id;
  nextNames[targetSlot] = newPlayer.player_name;

  const joinedNames = nextNames.join(' & ');
  const totalPenalty = Math.max(0, Number(penaltyGoals) || 0);
  const preserveArrayFields =
    Array.isArray(isHome ? target.home_player_ids : target.away_player_ids) || nextIds.length > 1;

  const updatedMatchup: Record<string, any> = { ...target };
  if (isHome) {
    updatedMatchup.home_original_player_id = target.home_original_player_id || currentPlayerId;
    updatedMatchup.home_original_player_name = target.home_original_player_name || currentPlayerName;
    updatedMatchup.home_player_id = nextIds[0];
    updatedMatchup.home_player_name = joinedNames;
    if (preserveArrayFields) {
      updatedMatchup.home_player_ids = nextIds;
      updatedMatchup.home_player_names = nextNames;
    }
    updatedMatchup.home_substituted = true;
    updatedMatchup.home_sub_penalty = totalPenalty;
  } else {
    updatedMatchup.away_original_player_id = target.away_original_player_id || currentPlayerId;
    updatedMatchup.away_original_player_name = target.away_original_player_name || currentPlayerName;
    updatedMatchup.away_player_id = nextIds[0];
    updatedMatchup.away_player_name = joinedNames;
    if (preserveArrayFields) {
      updatedMatchup.away_player_ids = nextIds;
      updatedMatchup.away_player_names = nextNames;
    }
    updatedMatchup.away_substituted = true;
    updatedMatchup.away_sub_penalty = totalPenalty;
  }

  const nextMatchups = matchups.map((m, i) => (i === matchupIndex ? (updatedMatchup as T) : m));
  return {
    nextMatchups,
    replacedPlayerName: currentPlayerName || currentPlayerId,
    totalPenalty,
  };
}
