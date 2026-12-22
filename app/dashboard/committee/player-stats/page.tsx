'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useTournamentContext } from '@/contexts/TournamentContext';
import { useTournament } from '@/hooks/useTournaments';
import TournamentSelector from '@/components/TournamentSelector';
import { GloveIcon } from '@/components/ui/CustomIcons';
import { useRouter } from 'next/navigation';
import { fetchWithTokenRefresh } from '@/lib/token-refresh';
import Link from 'next/link';
import { BarChart2, ArrowLeft, Pencil, Check, Search, Calendar, Users, Trophy, ClipboardList, ShieldAlert, CheckCircle, Star, Activity, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, RefreshCw, Globe } from 'lucide-react';
import { db } from '@/lib/firebase/client';

import PlayerPhoto from '@/components/PlayerPhoto';
import { normalizeStr } from '@/lib/utils/normalizeStr';
import AuthGuard from '@/components/auth/AuthGuard';

interface PlayerStats {
  id: string;
  player_id: string;
  player_name: string;
  season_id: string;
  team: string;
  points: number;
  base_points: number;
  matches_played: number;
  goals_scored: number;
  goals_conceded: number;
  goal_difference: number;
  wins: number;
  draws: number;
  losses: number;
  clean_sheets: number;
  auction_value?: number;
  star_rating?: number;
}

interface MatchdayStats {
  matchday: number;
  fixture_id: string;
  player_side: 'home' | 'away';
  home_team_name: string;
  away_team_name: string;
  home_player_name: string;
  away_player_name: string;
  goals_scored: number;
  goals_conceded: number;
  goal_difference: number;
  points: number;
  was_substitute: boolean;
}

interface Season {
  id: string;
  name: string;
}

const getCategoryColor = (category: string) => {
  const cat = (category || '').replace(/^cat_/i, '').trim().toUpperCase();
  if (cat === 'RED') return 'bg-rose-50 text-rose-700 border-rose-200/50';
  if (cat === 'BLUE') return 'bg-blue-50 text-blue-700 border-blue-200/50';
  if (cat === 'GOLD') return 'bg-amber-50 text-amber-700 border-amber-200/50';
  if (cat === 'SILVER') return 'bg-slate-100 text-slate-700 border-slate-200/50';
  if (cat === 'BLACK') return 'bg-slate-900 text-slate-100 border-slate-950';
  if (cat === 'WHITE') return 'bg-white text-slate-800 border-slate-200';
  return 'bg-emerald-50 text-emerald-700 border-emerald-200/50';
};

export default function PlayerStatsPage() {
  const { user, loading: authLoading } = useAuth();
  const { userSeasonId } = usePermissions();
  const { selectedTournamentId, setSeasonId } = useTournamentContext();
  const { data: tournament } = useTournament(selectedTournamentId);
  const router = useRouter();
  const [showOverall, setShowOverall] = useState(false);
  const prevTournamentIdRef = useRef<string | null>(selectedTournamentId);

  useEffect(() => {
    if (
      prevTournamentIdRef.current !== null &&
      selectedTournamentId &&
      prevTournamentIdRef.current !== selectedTournamentId
    ) {
      setShowOverall(false);
    }
    prevTournamentIdRef.current = selectedTournamentId;
  }, [selectedTournamentId]);
  const [players, setPlayers] = useState<PlayerStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<keyof PlayerStats>('points');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [editMode, setEditMode] = useState(false);
  const [editedPlayers, setEditedPlayers] = useState<Map<string, Partial<PlayerStats>>>(new Map());
  const [saving, setSaving] = useState(false);
  const [expandedPlayer, setExpandedPlayer] = useState<string | null>(null);
  const [matchdayStats, setMatchdayStats] = useState<Map<string, MatchdayStats[]>>(new Map());
  const [loadingMatchday, setLoadingMatchday] = useState<string | null>(null);
  const [playerTotalPoints, setPlayerTotalPoints] = useState<Map<string, number>>(new Map());
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [selectedSeason, setSelectedSeason] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(20);
  const [loadingTotals, setLoadingTotals] = useState<boolean>(false);
  const [recalculating, setRecalculating] = useState<boolean>(false);
  const [recalcSuccess, setRecalcSuccess] = useState<string | null>(null);

  const handleRecalculateStats = async () => {
    if (!selectedSeason) return;
    if (!confirm(`Recalculate all player statistics for ${selectedSeason}?\n\nThis will re-evaluate Matches Played, W/D/L, Goals, Clean Sheets, and Points across all completed fixtures.`)) {
      return;
    }

    setRecalculating(true);
    setRecalcSuccess(null);
    try {
      const response = await fetchWithTokenRefresh('/api/admin/recalculate-all-player-stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ season_id: selectedSeason }),
      });
      if (response.ok) {
        const data = await response.json();
        setRecalcSuccess(`Stats recalculated successfully! Updated ${data.playersUpdated || 0} players across ${data.fixturesProcessed || 0} completed fixtures.`);
        setPlayerTotalPoints(new Map());
        setMatchdayStats(new Map());
        await loadPlayers();
      } else {
        const err = await response.json();
        alert(`Recalculation failed: ${err.error || 'Unknown error'}`);
      }
    } catch (err: any) {
      console.error('Error recalculating player stats:', err);
      alert(`Error recalculating stats: ${err.message || 'Unknown error'}`);
    } finally {
      setRecalculating(false);
    }
  };

  useEffect(() => {
    const loadActiveSeason = async () => {
      try {
        setLoading(true);
        let activeSeasonId = userSeasonId || '';
        let activeSeasonName = '';

        // If no userSeasonId, fallback to first active season
        if (!activeSeasonId) {
          const seasonsRes = await fetch('/api/seasons');
          const seasonsJson = await seasonsRes.json();
          const seasonsList = seasonsJson.data || seasonsJson.seasons || [];
          for (const s of seasonsList) {
            if (s.status === 'active' || s.status !== 'completed') {
              activeSeasonId = s.id;
              activeSeasonName = s.name || `Season ${s.season_number || ''}`;
              break;
            }
          }
        }

        if (activeSeasonId) {
          // Fetch the season list to get the friendly name
          const response = await fetchWithTokenRefresh('/api/seasons');
          if (response.ok) {
            const data = await response.json();
            const foundSeason = (data.seasons || []).find((s: Season) => s.id === activeSeasonId);
            activeSeasonName = foundSeason ? foundSeason.name : activeSeasonId;
          }
          
          setSeasons([{ id: activeSeasonId, name: activeSeasonName || activeSeasonId }]);
          setSelectedSeason(activeSeasonId);
          setSeasonId(activeSeasonId);
        }
      } catch (error: any) {
        console.error('Error loading active season:', error);
      } finally {
        setLoading(false);
      }
    };
    
    if (user && (user.role === 'committee_admin' || user.role === 'super_admin')) {
      loadActiveSeason();
    }
  }, [user, userSeasonId]);

  useEffect(() => {
    if (!showOverall && selectedTournamentId && editMode) {
      setEditMode(false);
      setEditedPlayers(new Map());
    }
  }, [showOverall, selectedTournamentId, editMode]);

  useEffect(() => {
    if (user && (user.role === 'committee_admin' || user.role === 'super_admin') && selectedSeason) {
      loadPlayers();
    }
  }, [user, selectedSeason, selectedTournamentId, showOverall]);

  const activeTournamentFilter = !showOverall && selectedTournamentId ? selectedTournamentId : null;

  const loadPlayers = async () => {
    if (!selectedSeason) {
      console.warn('No season selected');
      return;
    }
    
    setLoading(true);
    try {
      const tournamentParam = activeTournamentFilter
        ? `&tournament_id=${encodeURIComponent(activeTournamentFilter)}`
        : '';
      const response = await fetchWithTokenRefresh(`/api/committee/player-stats?season_id=${selectedSeason}${tournamentParam}`);
      if (response.ok) {
        const data = await response.json();
        setPlayers(data.players || []);
        setPlayerTotalPoints(new Map());
        setMatchdayStats(new Map());
        setExpandedPlayer(null);
        setCurrentPage(1);
      }
    } catch (error: any) {
      console.error('Error loading players:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadMatchdayStats = async (playerId: string) => {
    if (matchdayStats.has(playerId)) {
      // Already loaded, just toggle
      setExpandedPlayer(expandedPlayer === playerId ? null : playerId);
      return;
    }

    setLoadingMatchday(playerId);
    try {
      const tournamentParam = activeTournamentFilter
        ? `&tournament_id=${encodeURIComponent(activeTournamentFilter)}`
        : '';
      const response = await fetchWithTokenRefresh(`/api/committee/player-matchday-stats?player_id=${playerId}&season_id=${selectedSeason}${tournamentParam}`);
      if (response.ok) {
        const data = await response.json();
        const newMatchdayStats = new Map(matchdayStats);
        newMatchdayStats.set(playerId, data.matchdayStats || []);
        setMatchdayStats(newMatchdayStats);
        
        // Store total points for this player
        const newPlayerTotalPoints = new Map(playerTotalPoints);
        newPlayerTotalPoints.set(playerId, data.totalPoints || 0);
        setPlayerTotalPoints(newPlayerTotalPoints);
        
        setExpandedPlayer(playerId);
      }
    } catch (error: any) {
      console.error('Error loading matchday stats:', error);
    } finally {
      setLoadingMatchday(null);
    }
  };

  const toggleEditMode = () => {
    if (editMode) {
      setEditedPlayers(new Map());
    }
    setEditMode(!editMode);
  };

  const updatePlayerValue = (playerId: string, field: keyof PlayerStats, value: number | string) => {
    const currentEdits = new Map(editedPlayers);
    const playerEdits = currentEdits.get(playerId) || {};
    currentEdits.set(playerId, { ...playerEdits, [field]: value });
    setEditedPlayers(currentEdits);
  };

  const getPlayerValue = (player: PlayerStats, field: keyof PlayerStats): number | string => {
    const edits = editedPlayers.get(player.id);
    if (edits && field in edits) {
      return edits[field] as number | string;
    }
    return player[field] as number;
  };

  // Calculate star rating from points
  const calculateStarRating = (points: number): number => {
    if (points >= 350) return 10;
    if (points >= 300) return 9;
    if (points >= 250) return 8;
    if (points >= 210) return 7;
    if (points >= 175) return 6;
    if (points >= 145) return 5;
    if (points >= 120) return 4;
    return 3;
  };

  // Get predicted changes for a player
  const getPredictedChanges = (player: PlayerStats) => {
    const currentPointsValue = getPlayerValue(player, 'points');
    const currentPoints = typeof currentPointsValue === 'string' ? parseInt(currentPointsValue) || 100 : currentPointsValue;
    const oldStarRating = player.star_rating || 3;
    const newStarRating = calculateStarRating(currentPoints);

    return {
      starRatingChanged: newStarRating !== oldStarRating,
      oldStarRating,
      newStarRating,
    };
  };

  const saveAllChanges = async () => {
    if (editedPlayers.size === 0) {
      setEditMode(false);
      return;
    }

    setSaving(true);
    try {
      const updates = Array.from(editedPlayers.entries()).map(([playerId, edits]) => {
        const player = players.find(p => p.id === playerId);
        
        // Parse and validate values, ensuring minimum points of 100
        const points = typeof edits.points === 'string' ? parseInt(edits.points) : edits.points;
        const validatedPoints = Math.max(100, points ?? player?.points ?? 100);
        
        return {
          player_id: playerId,
          player_name: player?.player_name,
          points: validatedPoints,
          base_points: typeof edits.base_points === 'string' ? parseInt(edits.base_points) || 0 : edits.base_points ?? player?.base_points ?? 0,
          matches_played: typeof edits.matches_played === 'string' ? parseInt(edits.matches_played) || 0 : edits.matches_played ?? player?.matches_played ?? 0,
          goals_scored: typeof edits.goals_scored === 'string' ? parseInt(edits.goals_scored) || 0 : edits.goals_scored ?? player?.goals_scored ?? 0,
          goals_conceded: typeof edits.goals_conceded === 'string' ? parseInt(edits.goals_conceded) || 0 : edits.goals_conceded ?? player?.goals_conceded ?? 0,
          wins: typeof edits.wins === 'string' ? parseInt(edits.wins) || 0 : edits.wins ?? player?.wins ?? 0,
          draws: typeof edits.draws === 'string' ? parseInt(edits.draws) || 0 : edits.draws ?? player?.draws ?? 0,
          losses: typeof edits.losses === 'string' ? parseInt(edits.losses) || 0 : edits.losses ?? player?.losses ?? 0,
          clean_sheets: typeof edits.clean_sheets === 'string' ? parseInt(edits.clean_sheets) || 0 : edits.clean_sheets ?? player?.clean_sheets ?? 0,
        };
      });

      const starChanges: string[] = [];

      for (const update of updates) {
        const response = await fetchWithTokenRefresh('/api/committee/player-stats', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(update)
        });

        if (!response.ok) {
          throw new Error('Failed to update player');
        }

        const result = await response.json();
        
        // Track star rating changes
        if (result.starRatingChanged) {
          starChanges.push(
            `${update.player_name}: ${result.oldStarRating}★ → ${result.newStarRating}★`
          );
        }
      }

      // Show notification if any star ratings changed
      if (starChanges.length > 0) {
        alert(
          `✅ Updates saved!\n\n⭐ Star Rating Changes:\n${starChanges.join('\n')}\n\nSalaries have been automatically recalculated.`
        );
      }

      await loadPlayers();
      setEditedPlayers(new Map());
      setEditMode(false);
    } catch (error: any) {
      console.error('Error saving changes:', error);
      alert('Error saving changes. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleSort = (column: keyof PlayerStats) => {
    if (sortBy === column) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(column);
      setSortOrder('desc');
    }
    setCurrentPage(1);
  };

  const filteredPlayers = players
    .filter(p =>
      normalizeStr(p.player_name).includes(normalizeStr(searchTerm)) ||
      normalizeStr(p.team).includes(normalizeStr(searchTerm))
    )
    .sort((a, b) => {
      const aVal = a[sortBy] ?? 0;
      const bVal = b[sortBy] ?? 0;
      
      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortOrder === 'asc' 
          ? aVal.localeCompare(bVal)
          : bVal.localeCompare(aVal);
      }
      
      return sortOrder === 'asc' 
        ? (aVal as number) - (bVal as number)
        : (bVal as number) - (aVal as number);
    });

  const totalPages = Math.max(1, Math.ceil(filteredPlayers.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (safeCurrentPage - 1) * pageSize;
  const endIndex = Math.min(filteredPlayers.length, startIndex + pageSize);
  const paginatedPlayers = filteredPlayers.slice(startIndex, endIndex);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  // Automatically load total points for all players on the current page
  useEffect(() => {
    if (!selectedSeason || paginatedPlayers.length === 0) return;

    const needed = paginatedPlayers.filter(p => !playerTotalPoints.has(p.id));
    if (needed.length === 0) return;

    let isSubscribed = true;
    setLoadingTotals(true);

    const fetchPageTotals = async () => {
      try {
        const results = await Promise.all(
          needed.map(async (p) => {
            try {
              const res = await fetchWithTokenRefresh(
                `/api/committee/player-matchday-stats?player_id=${p.id}&season_id=${selectedSeason}`
              );
              if (res.ok) {
                const data = await res.json();
                return { id: p.id, total: data.totalPoints ?? 0 };
              }
            } catch (err) {
              console.error(`Error loading total for ${p.player_name}:`, err);
            }
            return { id: p.id, total: 0 };
          })
        );

        if (isSubscribed) {
          setPlayerTotalPoints(prev => {
            const next = new Map(prev);
            results.forEach(r => next.set(r.id, r.total));
            return next;
          });
        }
      } finally {
        if (isSubscribed) {
          setLoadingTotals(false);
        }
      }
    };

    fetchPageTotals();

    return () => {
      isSubscribed = false;
    };
  }, [selectedSeason, currentPage, pageSize, paginatedPlayers.map(p => p.id).join(',')]);

  const SortIcon = ({ field }: { field: keyof PlayerStats }) => {
    if (sortBy !== field) {
      return (
        <svg className="w-3 h-3 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
        </svg>
      );
    }
    if (sortOrder === 'asc') {
      return (
        <svg className="w-3 h-3 text-amber-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 15l7-7 7 7" />
        </svg>
      );
    } else {
      return (
        <svg className="w-3 h-3 text-amber-500 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
        </svg>
      );
    }
  };

  if (authLoading || loading) {
    return (
      <div className="console-bg min-h-screen flex items-center justify-center relative font-mono">
        <div className="absolute top-0 left-0 right-0 h-96 bg-gradient-to-b from-[#D4AF37]/5 to-transparent pointer-events-none" />
        <div className="text-center relative z-10">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-amber-500 mx-auto"></div>
          <p className="mt-4 text-sm text-slate-550 uppercase tracking-wider font-extrabold font-mono">Loading Player Statistics...</p>
        </div>
      </div>
    );
  }

  if (!user || (user.role !== 'committee_admin' && user.role !== 'super_admin')) return null;

  return (
    <AuthGuard requiredRole="committee_admin">
    <div className="console-bg min-h-screen text-slate-800 relative pt-5 lg:pt-24 pb-8 sm:pb-12 px-4 sm:px-6">
      {/* Ambient Gold Glow */}
      <div className="absolute top-0 left-0 right-0 h-96 bg-gradient-to-b from-[#D4AF37]/5 to-transparent pointer-events-none" />

      <div className="max-w-7xl mx-auto relative z-10 space-y-6 font-mono">
        {/* Back Link */}
        <Link
          href="/dashboard/committee"
          className="px-3 py-1.5 bg-white border border-slate-200/60 rounded-xl shadow-sm hover:border-amber-400/40 hover:text-amber-600 transition-all font-mono text-xs uppercase tracking-wider font-extrabold flex items-center justify-center w-fit mb-4"
        >
          <ArrowLeft className="w-4 h-4 mr-1.5 text-slate-600" />
          Dashboard
        </Link>

        {/* Header Title Card */}
        <div className="console-card bg-white border border-slate-200/60 rounded-2xl p-5 sm:p-6 shadow-sm font-mono relative overflow-hidden">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-slate-800 border border-slate-900 rounded-2xl flex items-center justify-center shadow-lg shadow-amber-500/5 flex-shrink-0">
                <BarChart2 className="w-6 h-6 text-amber-400" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-extrabold uppercase tracking-wider text-slate-800">
                  Player Statistics
                </h1>
                <p className="text-xs text-slate-500 uppercase font-semibold mt-1">
                  Track and modify performance details for all league players
                </p>
              </div>
            </div>

            {/* Action Buttons (Edit Mode / Cancel / Save) */}
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              {editMode ? (
                <>
                  <button
                    onClick={toggleEditMode}
                    disabled={saving}
                    className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 font-extrabold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer disabled:opacity-50 shadow-sm font-mono"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={saveAllChanges}
                    disabled={saving || editedPlayers.size === 0}
                    className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl border border-emerald-600 transition-all cursor-pointer disabled:opacity-50 shadow-sm flex items-center gap-1.5 font-mono"
                  >
                    {saving ? (
                      <>
                        <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-white"></div>
                        Saving...
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Save Changes {editedPlayers.size > 0 && `(${editedPlayers.size})`}
                      </>
                    )}
                  </button>
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleRecalculateStats}
                    disabled={recalculating}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white border border-blue-700 font-extrabold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer shadow-md flex items-center gap-1.5 font-mono disabled:opacity-50"
                    title="Recalculate all player stats from completed matchdays"
                  >
                    {recalculating ? (
                      <>
                        <div className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-white"></div>
                        Syncing...
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-3.5 h-3.5" />
                        Sync Stats
                      </>
                    )}
                  </button>
                  <button
                    onClick={toggleEditMode}
                    disabled={Boolean(activeTournamentFilter)}
                    title={activeTournamentFilter ? 'Switch to Overall Season to edit player stats' : 'Edit player stats'}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-amber-400 border border-slate-900 font-extrabold text-xs uppercase tracking-wider rounded-xl transition-all cursor-pointer shadow-md flex items-center gap-1.5 font-mono disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit Mode
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Recalculation success notification */}
        {recalcSuccess && (
          <div className="console-card bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-2xl p-4 shadow-sm font-mono flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle className="w-5 h-5 text-emerald-600 flex-shrink-0" />
              <p className="text-xs uppercase font-extrabold tracking-wide">{recalcSuccess}</p>
            </div>
            <button onClick={() => setRecalcSuccess(null)} className="text-emerald-700 hover:text-emerald-900 text-sm font-bold uppercase">&times;</button>
          </div>
        )}

        {/* Edit mode warning notification */}
        {editMode && (
          <div className="console-card bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl p-4 shadow-sm font-mono flex items-center gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 flex-shrink-0" />
            <p className="text-xs uppercase font-extrabold tracking-wide">
              Edit mode is active. Modify values directly in the cells. Don't forget to save!
            </p>
          </div>
        )}

        {/* Season, Tournament & Search Filter Container */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Season Indicator */}
          <div className="console-card bg-white border border-slate-200/60 rounded-2xl p-5 sm:p-6 shadow-sm font-mono flex flex-col justify-between">
            <div className="flex items-center gap-2 mb-3">
              <Calendar className="w-4 h-4 text-amber-500" />
              <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">Current Season</h3>
            </div>
            {seasons.length === 0 ? (
              <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200/40 rounded-xl w-fit">
                <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-amber-500"></div>
                <span className="text-[10px] text-slate-500 font-bold uppercase">Loading...</span>
              </div>
            ) : (
              <div className="flex items-center">
                <span className="bg-slate-800 text-amber-400 border border-slate-900 px-4 py-2 text-xs font-mono uppercase tracking-wider font-extrabold rounded-xl shadow-md">
                  {seasons.find((s) => s.id === selectedSeason)?.name || selectedSeason}
                </span>
              </div>
            )}
          </div>

          {/* Tournament Filter */}
          <div className="console-card bg-white border border-slate-200/60 rounded-2xl p-5 sm:p-6 shadow-sm font-mono flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Trophy className="w-4 h-4 text-amber-500" />
                <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">Tournament Scope</h3>
              </div>
              <TournamentSelector />
            </div>
            <div className="flex gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowOverall(false)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-mono uppercase font-extrabold tracking-wider transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  !showOverall
                    ? 'bg-slate-800 text-amber-400 border border-slate-900 shadow-sm'
                    : 'bg-slate-50 text-slate-500 hover:text-slate-800 border border-slate-200/60'
                }`}
              >
                <Trophy className="w-3.5 h-3.5" />
                {tournament?.tournament_name || 'Tournament'}
              </button>
              <button
                type="button"
                onClick={() => setShowOverall(true)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-mono uppercase font-extrabold tracking-wider transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  showOverall
                    ? 'bg-slate-800 text-amber-400 border border-slate-900 shadow-sm'
                    : 'bg-slate-50 text-slate-500 hover:text-slate-800 border border-slate-200/60'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                Overall Season
              </button>
            </div>
          </div>

          {/* Search Card */}
          <div className="console-card bg-white border border-slate-200/60 rounded-2xl p-5 sm:p-6 shadow-sm font-mono flex flex-col justify-between">
            <div className="flex items-center gap-2 mb-3">
              <Search className="w-4 h-4 text-amber-500" />
              <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">Search Player</h3>
            </div>
            <div className="relative flex-1 flex items-center">
              <input
                type="text"
                placeholder="Search player or team name..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full py-2 px-4 bg-slate-50 border border-slate-200/60 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all font-mono"
              />
            </div>
            <div className="mt-3 text-[10px] text-slate-550 font-mono font-extrabold uppercase tracking-wider">
              Filtering {filteredPlayers.length} of {players.length} players
            </div>
          </div>
        </div>

        {/* Players Table Container */}
        <div className="console-card bg-white border border-slate-200/60 rounded-2xl overflow-hidden font-mono shadow-sm">
          <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/40 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <ClipboardList className="w-5 h-5 text-slate-500" />
              <div>
                <h3 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider">Player Standings & Stats</h3>
                <p className="text-[10px] text-slate-400 font-bold uppercase mt-0.5">Click expand button for matchday performance breakdown</p>
              </div>
            </div>
            <div className="text-[10px] text-slate-550 font-mono font-extrabold uppercase tracking-wider">
              Sorted by <span className="text-slate-800 font-extrabold">{sortBy === 'player_name' ? 'Name' : sortBy.replace('_', ' ').toUpperCase()}</span>
            </div>
          </div>

          <div className="hidden sm:block overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100 text-center font-mono">
              <thead className="bg-slate-50/50 border-b border-slate-100 text-[10px] text-slate-550 font-mono font-extrabold uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3.5 w-12 text-center">
                    <span className="sr-only">Expand</span>
                  </th>
                  <th
                    onClick={() => handleSort('player_name')}
                    className="px-4 py-3.5 text-left font-bold uppercase tracking-wider cursor-pointer hover:bg-slate-100/50 hover:text-slate-800 transition-colors"
                  >
                    <div className="flex items-center gap-1.5">
                      Player
                      <SortIcon field="player_name" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('team')}
                    className="px-4 py-3.5 text-left font-bold uppercase tracking-wider cursor-pointer hover:bg-slate-100/50 hover:text-slate-800 transition-colors"
                  >
                    <div className="flex items-center gap-1.5">
                      Team
                      <SortIcon field="team" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('points')}
                    className="px-4 py-3.5 font-bold uppercase tracking-wider cursor-pointer hover:bg-slate-100/50 hover:text-slate-800 transition-colors"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      Points
                      <SortIcon field="points" />
                    </div>
                  </th>
                  <th className="px-4 py-3.5 font-bold uppercase tracking-wider">
                    Change
                  </th>
                  <th className="px-4 py-3.5 font-bold uppercase tracking-wider">
                    Total
                  </th>
                  <th
                    onClick={() => handleSort('matches_played')}
                    className="px-4 py-3.5 font-bold uppercase tracking-wider cursor-pointer hover:bg-slate-100/50 hover:text-slate-800 transition-colors"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      MP
                      <SortIcon field="matches_played" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('goals_scored')}
                    className="px-4 py-3.5 font-bold uppercase tracking-wider cursor-pointer hover:bg-slate-100/50 hover:text-slate-800 transition-colors"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      GS
                      <SortIcon field="goals_scored" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('goals_conceded')}
                    className="px-4 py-3.5 font-bold uppercase tracking-wider cursor-pointer hover:bg-slate-100/50 hover:text-slate-800 transition-colors"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      GC
                      <SortIcon field="goals_conceded" />
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('goal_difference')}
                    className="px-4 py-3.5 font-bold uppercase tracking-wider cursor-pointer hover:bg-slate-100/50 hover:text-slate-800 transition-colors"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      GD
                      <SortIcon field="goal_difference" />
                    </div>
                  </th>
                  <th className="px-4 py-3.5 font-bold uppercase tracking-wider">
                    W-D-L
                  </th>
                  <th
                    onClick={() => handleSort('clean_sheets')}
                    className="px-4 py-3.5 font-bold uppercase tracking-wider cursor-pointer hover:bg-slate-100/50 hover:text-slate-800 transition-colors"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      CS
                      <SortIcon field="clean_sheets" />
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white/40 divide-y divide-slate-100/60">
                {filteredPlayers.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-6 py-12 text-center text-slate-400">
                      <span className="text-4xl mb-3 block">👤</span>
                      <h3 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider mb-1">No Players Found</h3>
                      <p className="text-[10px] text-slate-400 uppercase font-semibold">Verify search input or try a different season</p>
                    </td>
                  </tr>
                ) : (
                  paginatedPlayers.map((player) => {
                    const hasEdits = editedPlayers.has(player.id);
                    const currentPointsValue = getPlayerValue(player, 'points');
                    const currentPoints = typeof currentPointsValue === 'string' ? parseInt(currentPointsValue) || 100 : currentPointsValue;
                    const hasTotal = playerTotalPoints.has(player.id);
                    const totalPoints = playerTotalPoints.get(player.id) || 0;
                    const discrepancy = hasTotal ? currentPoints - totalPoints : null;
                    const predictions = getPredictedChanges(player);

                    return (
                      <React.Fragment key={player.id}>
                        <tr className={`hover:bg-slate-50/50 transition-colors text-center ${hasEdits ? 'bg-amber-50/50' : ''}`}>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <button
                              onClick={() => loadMatchdayStats(player.id)}
                              disabled={loadingMatchday === player.id}
                              className="p-1 hover:bg-slate-100 border border-slate-200/60 rounded-lg transition-all disabled:opacity-50 cursor-pointer"
                            >
                              {loadingMatchday === player.id ? (
                                <div className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-amber-500"></div>
                              ) : expandedPlayer === player.id ? (
                                <svg className="w-3.5 h-3.5 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 15l7-7 7 7" />
                                </svg>
                              ) : (
                                <svg className="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
                                </svg>
                              )}
                            </button>
                          </td>
                          <td className="px-4 py-3.5 text-left whitespace-nowrap font-bold text-slate-800">
                            <div className="flex items-center gap-3">
                              <div className="flex-shrink-0 w-8 h-8 overflow-hidden relative">
                                <PlayerPhoto
                                  photoUrl={(player as any).photo_url}
                                  playerName={player.player_name}
                                  shape="circle"
                                  size={32}
                                  className="rounded-xl border border-slate-900 shadow-md"
                                  posXCircle={(player as any).photo_position_x_circle}
                                  posYCircle={(player as any).photo_position_y_circle}
                                  scaleCircle={(player as any).photo_scale_circle}
                                />
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-black text-slate-800">{player.player_name}</span>
                                  {(player as any).category && (
                                    <span className={`text-[8px] font-black px-1.5 py-0.5 rounded-lg border uppercase tracking-wider ${getCategoryColor((player as any).category)}`}>
                                      {String((player as any).category).replace(/^cat_/i, '').trim()}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-left whitespace-nowrap text-xs font-extrabold text-slate-500 uppercase">
                            {player.team || 'Unassigned'}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {editMode ? (
                              <input
                                type="number"
                                min="100"
                                value={getPlayerValue(player, 'points')}
                                onChange={(e) => updatePlayerValue(player.id, 'points', e.target.value === '' ? '' : parseInt(e.target.value))}
                                onBlur={(e) => {
                                  const val = parseInt(e.target.value);
                                  if (isNaN(val) || val < 100) {
                                    updatePlayerValue(player.id, 'points', 100);
                                  }
                                }}
                                className="w-16 px-1.5 py-0.5 text-xs border border-slate-305 rounded text-center font-bold text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 font-mono"
                                placeholder="100"
                              />
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-black border uppercase tracking-wider bg-slate-800 text-amber-400 border-slate-900">
                                {player.points || 0}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {hasTotal && discrepancy !== null ? (
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-black border ${
                                discrepancy === 0
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/50'
                                  : discrepancy > 0
                                  ? 'bg-amber-50 text-amber-700 border-amber-300'
                                  : 'bg-rose-50 text-rose-700 border-rose-300'
                              }`}>
                                {discrepancy === 0 ? '0' : (discrepancy > 0 ? `+${discrepancy}` : discrepancy)}
                              </span>
                            ) : loadingTotals ? (
                              <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-amber-500 mx-auto"></div>
                            ) : (
                              <span className="text-xs text-slate-400 font-bold">-</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {hasTotal ? (
                              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-black border uppercase tracking-wider ${
                                totalPoints > 0 
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200/50' 
                                  : totalPoints < 0
                                  ? 'bg-rose-50 text-rose-700 border-rose-200/50'
                                  : 'bg-slate-50 text-slate-600 border-slate-200/50'
                              }`}>
                                {totalPoints > 0 ? '+' : ''}{totalPoints}
                              </span>
                            ) : loadingTotals ? (
                              <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-amber-500 mx-auto"></div>
                            ) : (
                              <span className="text-[10px] text-slate-400 font-bold">-</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap text-xs font-extrabold text-slate-700">
                            {editMode ? (
                              <input
                                type="number"
                                value={getPlayerValue(player, 'matches_played')}
                                onChange={(e) => updatePlayerValue(player.id, 'matches_played', e.target.value === '' ? '' : parseInt(e.target.value))}
                                onBlur={(e) => {
                                  const val = parseInt(e.target.value);
                                  if (isNaN(val)) {
                                    updatePlayerValue(player.id, 'matches_played', 0);
                                  }
                                }}
                                className="w-12 px-1 py-0.5 text-xs border border-slate-300 rounded text-center text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 font-mono"
                                placeholder="0"
                              />
                            ) : (
                              player.matches_played || 0
                            )}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {editMode ? (
                              <input
                                type="number"
                                value={getPlayerValue(player, 'goals_scored')}
                                onChange={(e) => updatePlayerValue(player.id, 'goals_scored', e.target.value === '' ? '' : parseInt(e.target.value))}
                                onBlur={(e) => {
                                  const val = parseInt(e.target.value);
                                  if (isNaN(val)) {
                                    updatePlayerValue(player.id, 'goals_scored', 0);
                                  }
                                }}
                                className="w-12 px-1 py-0.5 text-xs border border-slate-300 rounded text-center text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 font-mono"
                                placeholder="0"
                              />
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black border uppercase tracking-wider bg-emerald-50 text-emerald-700 border-emerald-200/40">
                                <Activity className="w-4 h-4 inline-block text-emerald-500 mr-1 align-text-bottom" /> {player.goals_scored || 0}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap text-xs font-semibold text-rose-600">
                            {editMode ? (
                              <input
                                type="number"
                                value={getPlayerValue(player, 'goals_conceded')}
                                onChange={(e) => updatePlayerValue(player.id, 'goals_conceded', e.target.value === '' ? '' : parseInt(e.target.value))}
                                onBlur={(e) => {
                                  const val = parseInt(e.target.value);
                                  if (isNaN(val)) {
                                    updatePlayerValue(player.id, 'goals_conceded', 0);
                                  }
                                }}
                                className="w-12 px-1 py-0.5 text-xs border border-slate-300 rounded text-center text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 font-mono"
                                placeholder="0"
                              />
                            ) : (
                              player.goals_conceded || 0
                            )}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-black border ${
                              player.goal_difference > 0 
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200/50' 
                                : player.goal_difference < 0
                                ? 'bg-rose-50 text-rose-700 border-rose-200/50'
                                : 'bg-slate-50 text-slate-600 border-slate-200/50'
                            }`}>
                              {player.goal_difference > 0 ? '+' : ''}{player.goal_difference || 0}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap text-xs font-extrabold text-slate-600">
                            <span className="text-emerald-600 font-bold">{getPlayerValue(player, 'wins')}</span>-
                            <span className="text-slate-400">{getPlayerValue(player, 'draws')}</span>-
                            <span className="text-rose-600 font-bold">{getPlayerValue(player, 'losses')}</span>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap text-xs font-extrabold text-slate-700">
                            {editMode ? (
                              <input
                                type="number"
                                value={getPlayerValue(player, 'clean_sheets')}
                                onChange={(e) => updatePlayerValue(player.id, 'clean_sheets', e.target.value === '' ? '' : parseInt(e.target.value))}
                                onBlur={(e) => {
                                  const val = parseInt(e.target.value);
                                  if (isNaN(val)) {
                                    updatePlayerValue(player.id, 'clean_sheets', 0);
                                  }
                                }}
                                className="w-12 px-1 py-0.5 text-xs border border-slate-300 rounded text-center text-slate-800 bg-white focus:outline-none focus:ring-1 focus:ring-amber-500 focus:border-amber-500 font-mono"
                                placeholder="0"
                              />
                            ) : (
                              player.clean_sheets || 0
                            )}
                          </td>
                        </tr>

                        {/* Expanded Matchday Stats Drawer inside the table */}
                        {expandedPlayer === player.id && matchdayStats.has(player.id) && (
                          <tr className="bg-slate-50/[0.15]">
                            <td colSpan={12} className="px-6 py-6 border-t border-b border-slate-100">
                              <div className="console-card bg-white border border-slate-200/60 rounded-xl p-5 shadow-inner font-mono">
                                <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-2">
                                  <span className="text-base"><BarChart2 className="w-4 h-4 inline-block text-slate-500 mr-1 align-text-bottom" /></span>
                                  <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                                    Matchday Breakdown - {player.player_name}
                                  </h4>
                                </div>

                                {matchdayStats.get(player.id)!.length === 0 ? (
                                  <div className="text-center py-6 text-slate-400">
                                    <p className="text-[10px] font-bold uppercase">No completed matches in this range</p>
                                  </div>
                                ) : (
                                  <div className="overflow-x-auto">
                                    <table className="min-w-full divide-y divide-slate-100 text-center font-mono">
                                      <thead className="bg-slate-50/50 border-b border-slate-100 text-[9px] text-slate-550 font-mono font-extrabold uppercase tracking-wider">
                                        <tr>
                                          <th className="px-3 py-2 text-left">Round</th>
                                          <th className="px-3 py-2 text-left">Matchup</th>
                                          <th className="px-3 py-2">Opp. Cat</th>
                                          <th className="px-3 py-2">Score</th>
                                          <th className="px-3 py-2">GD</th>
                                          <th className="px-3 py-2">Points Breakdown</th>
                          <th className="px-3 py-2">Points</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100/50 bg-white/40">
                                          {matchdayStats.get(player.id)!.map((match, idx) => {
                                            const isNullMatch = !!(match as any).is_null;
                                            const oppCatName = ((match as any).opponent_category || ((match as any).player_side === 'home' ? (match as any).away_category : (match as any).home_category) || 'RED').toUpperCase().replace(/^CAT_/i, '').trim();
                                            const ptsReason = isNullMatch
                                              ? 'NULL / VOID (EXCLUDED - 0 Pts)'
                                              : (match as any).points_reason || `${(match.goal_difference > 0 ? 'WIN' : match.goal_difference === 0 ? 'DRAW' : 'LOSS')} VS ${oppCatName} (${match.points >= 0 ? '+' : ''}${match.points} Pts)`;

                                            return (
                                              <tr key={idx} className={`hover:bg-slate-50/20 text-xs ${isNullMatch ? 'bg-amber-50/20 opacity-75' : ''}`}>
                                                <td className="px-3 py-2.5 text-left whitespace-nowrap">
                                                  <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black border uppercase tracking-wider bg-slate-800 text-amber-400 border-slate-900">
                                                    R{match.matchday}
                                                  </span>
                                                  {isNullMatch && (
                                                    <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-300 uppercase">
                                                      NULL / VOID
                                                    </span>
                                                  )}
                                                  {match.was_substitute && (
                                                    <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200/50 uppercase">
                                                      SUB
                                                    </span>
                                                  )}
                                                </td>
                                                <td className="px-3 py-2.5 text-left">
                                                  <div className="text-slate-800 font-medium">
                                                    {match.player_side === 'home' ? (
                                                      <>
                                                        <span className="font-extrabold text-slate-800">{match.home_player_name}</span>
                                                        <span className="text-[9px] text-slate-400 font-bold ml-0.5">(H)</span>
                                                        <span className="text-slate-400 mx-1.5 font-bold">vs</span>
                                                        <span className="text-slate-500">{match.away_player_name}</span>
                                                        <span className="text-[9px] text-slate-400 font-bold ml-0.5">(A)</span>
                                                      </>
                                                    ) : (
                                                      <>
                                                        <span className="text-slate-500">{match.home_player_name}</span>
                                                        <span className="text-[9px] text-slate-400 font-bold ml-0.5">(H)</span>
                                                        <span className="text-slate-400 mx-1.5 font-bold">vs</span>
                                                        <span className="font-extrabold text-slate-800">{match.away_player_name}</span>
                                                        <span className="text-[9px] text-slate-400 font-bold ml-0.5">(A)</span>
                                                      </>
                                                    )}
                                                    <div className="text-[9px] text-slate-400 font-bold uppercase mt-0.5">
                                                      {match.home_team_name} vs {match.away_team_name}
                                                    </div>
                                                  </div>
                                                </td>
                                                <td className="px-3 py-2.5 whitespace-nowrap">
                                                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-[9px] font-black border uppercase tracking-wider ${
                                                    oppCatName.includes('RED')
                                                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                      : oppCatName.includes('BLACK')
                                                      ? 'bg-slate-900 text-white border-slate-800'
                                                      : oppCatName.includes('BLUE')
                                                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                                                      : 'bg-slate-100 text-slate-700 border-slate-300'
                                                  }`}>
                                                    {oppCatName}
                                                  </span>
                                                </td>
                                                <td className="px-3 py-2.5 font-bold text-slate-700 whitespace-nowrap">
                                                  {match.player_side === 'home'
                                                    ? `${match.goals_scored} - ${match.goals_conceded}`
                                                    : `${match.goals_conceded} - ${match.goals_scored}`}
                                                </td>
                                                <td className="px-3 py-2.5 whitespace-nowrap">
                                                  <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                                    isNullMatch
                                                      ? 'text-slate-400'
                                                      : match.goal_difference > 0 
                                                      ? 'text-emerald-600 font-black' 
                                                      : match.goal_difference < 0 
                                                      ? 'text-rose-600 font-black' 
                                                      : 'text-slate-500'
                                                  }`}>
                                                    {isNullMatch ? '-' : `${match.goal_difference > 0 ? '+' : ''}${match.goal_difference}`}
                                                  </span>
                                                </td>
                                                <td className="px-3 py-2.5 whitespace-nowrap">
                                                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-extrabold border ${
                                                    isNullMatch
                                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                                      : 'bg-slate-100 text-slate-700 border-slate-200'
                                                  }`}>
                                                    {ptsReason}
                                                  </span>
                                                </td>
                                                <td className="px-3 py-2.5 whitespace-nowrap">
                                                  <span className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black border ${
                                                    isNullMatch
                                                      ? 'bg-slate-50 text-slate-400 border-slate-200/50'
                                                      : match.points > 0 
                                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200/50' 
                                                      : match.points < 0 
                                                      ? 'bg-rose-50 text-rose-700 border-rose-200/50' 
                                                      : 'bg-slate-50 text-slate-600 border-slate-200/50'
                                                  }`}>
                                                    {isNullMatch ? '0' : `${match.points > 0 ? '+' : ''}${match.points}`}
                                                  </span>
                                                </td>
                                              </tr>
                                            );
                                          })}
                                      </tbody>
                                      <tfoot className="border-t border-slate-200 bg-slate-50/50 font-black text-xs text-slate-800">
                                        <tr>
                                          <td colSpan={4} className="px-3 py-3 text-right uppercase tracking-wider font-extrabold text-[10px] text-slate-405">
                                            Total Points:
                                          </td>
                                          <td className="px-3 py-3">
                                            <span className={`inline-flex items-center px-3 py-1 rounded-xl text-xs font-black border uppercase tracking-wider ${
                                              matchdayStats.get(player.id)!.reduce((sum, m) => sum + m.points, 0) > 0 
                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-300' 
                                                : matchdayStats.get(player.id)!.reduce((sum, m) => sum + m.points, 0) < 0 
                                                ? 'bg-rose-50 text-rose-700 border-rose-300' 
                                                : 'bg-slate-50 text-slate-600 border-slate-300'
                                            }`}>
                                              {matchdayStats.get(player.id)!.reduce((sum, m) => sum + m.points, 0) > 0 ? '+' : ''}
                                              {matchdayStats.get(player.id)!.reduce((sum, m) => sum + m.points, 0)}
                                            </span>
                                          </td>
                                        </tr>
                                      </tfoot>
                                    </table>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}

                        {/* Edit Mode preview changes row */}
                        {editMode && hasEdits && predictions.starRatingChanged && (
                          <tr key={`${player.id}-preview`} className="bg-gradient-to-r from-purple-50 to-blue-50 border-l-4 border-purple-500 font-mono">
                            <td colSpan={12} className="px-6 py-3 text-left">
                              <div className="flex items-center gap-4 text-xs">
                                <span className="font-extrabold text-slate-700 uppercase tracking-wider"><Star className="w-4 h-4 inline-block text-amber-400 fill-amber-400 mr-1 align-text-bottom" /> Star Rating Change:</span>
                                <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-black bg-amber-50 text-amber-700 border border-amber-200">
                                  {predictions.oldStarRating}<Star className="w-4 h-4 inline-block text-amber-400 fill-amber-400 mr-1 align-text-bottom" />
                                </span>
                                <span className="text-slate-400 font-bold"> &rarr; </span>
                                <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  {predictions.newStarRating}<Star className="w-4 h-4 inline-block text-amber-400 fill-amber-400 mr-1 align-text-bottom" />
                                </span>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile View */}
          <div className="sm:hidden space-y-4 px-3 pb-4 pt-2">
            {filteredPlayers.length === 0 ? (
              <div className="text-center py-8 text-slate-400 bg-white border border-slate-200/60 rounded-xl font-mono">
                <span className="text-4xl mb-2 block">👤</span>
                <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider mb-1">No Players Found</h3>
              </div>
            ) : (
              paginatedPlayers.map((player) => {
                const isExpanded = expandedPlayer === player.id;
                const hasEdits = editedPlayers.has(player.id);
                const currentPointsValue = getPlayerValue(player, 'points');
                const currentPoints = typeof currentPointsValue === 'string' ? parseInt(currentPointsValue) || 100 : currentPointsValue;
                const hasTotal = playerTotalPoints.has(player.id);
                const totalPoints = playerTotalPoints.get(player.id) || 0;
                const discrepancy = hasTotal ? currentPoints - totalPoints : null;
                const predictions = getPredictedChanges(player);

                return (

                  <div 
                    key={player.id} 
                    className={`console-card bg-white border border-slate-200/60 rounded-xl p-4 shadow-sm relative overflow-hidden font-mono ${hasEdits ? 'bg-amber-50/50 border-amber-300' : ''}`}
                  >
                    {/* Player Card Header */}
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="flex-shrink-0 w-8 h-8 bg-slate-800 border border-slate-900 rounded-xl flex items-center justify-center text-amber-400 font-extrabold text-xs shadow-md">
                          {player.player_name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <h3 className="text-xs font-black text-slate-800">{player.player_name}</h3>
                          <span className="block text-[9px] text-slate-400 font-bold uppercase mt-0.5">{player.team || 'Unassigned'}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {editMode ? (
                          <div className="flex items-center gap-1 font-mono">
                            <span className="text-[9px] text-slate-400 font-extrabold uppercase">Pts:</span>
                            <input
                              type="number"
                              min="100"
                              value={getPlayerValue(player, 'points')}
                              onChange={(e) => updatePlayerValue(player.id, 'points', e.target.value === '' ? '' : parseInt(e.target.value))}
                              onBlur={(e) => {
                                const val = parseInt(e.target.value);
                                if (isNaN(val) || val < 100) {
                                  updatePlayerValue(player.id, 'points', 100);
                                }
                              }}
                              className="w-14 px-1 py-0.5 text-xs border border-slate-300 rounded text-center text-slate-800 bg-white"
                            />
                          </div>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-black border uppercase tracking-wider bg-slate-800 text-amber-400 border-slate-900">
                            {player.points || 0}
                          </span>
                        )}
                        <button
                          onClick={() => loadMatchdayStats(player.id)}
                          disabled={loadingMatchday === player.id}
                          className="p-1 hover:bg-slate-100 border border-slate-200/60 rounded-lg transition-all disabled:opacity-50 cursor-pointer"
                        >
                          {loadingMatchday === player.id ? (
                            <div className="animate-spin rounded-full h-3 w-3 border-b-2 border-amber-500"></div>
                          ) : isExpanded ? (
                            <svg className="w-3.5 h-3.5 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 15l7-7 7 7" />
                            </svg>
                          ) : (
                            <svg className="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
                            </svg>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Quick Stats Grid */}
                    <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-slate-100 text-center text-xs font-mono">
                      <div className="bg-slate-50/50 p-1.5 rounded-lg border border-slate-100/40">
                        <p className="text-[9px] text-slate-400 font-bold uppercase mb-0.5">Played</p>
                        {editMode ? (
                          <input
                            type="number"
                            value={getPlayerValue(player, 'matches_played')}
                            onChange={(e) => updatePlayerValue(player.id, 'matches_played', e.target.value === '' ? '' : parseInt(e.target.value))}
                            onBlur={(e) => {
                              const val = parseInt(e.target.value);
                              if (isNaN(val)) {
                                updatePlayerValue(player.id, 'matches_played', 0);
                              }
                            }}
                            className="w-full px-1 py-0.5 text-[11px] border border-slate-300 rounded text-center text-slate-800 bg-white"
                          />
                        ) : (
                          <p className="font-extrabold text-slate-800">{player.matches_played || 0}</p>
                        )}
                      </div>
                      <div className="bg-slate-50/50 p-1.5 rounded-lg border border-slate-100/40">
                        <p className="text-[9px] text-slate-400 font-bold uppercase mb-0.5">Goals</p>
                        {editMode ? (
                          <input
                            type="number"
                            value={getPlayerValue(player, 'goals_scored')}
                            onChange={(e) => updatePlayerValue(player.id, 'goals_scored', e.target.value === '' ? '' : parseInt(e.target.value))}
                            onBlur={(e) => {
                              const val = parseInt(e.target.value);
                              if (isNaN(val)) {
                                updatePlayerValue(player.id, 'goals_scored', 0);
                              }
                            }}
                            className="w-full px-1 py-0.5 text-[11px] border border-slate-300 rounded text-center text-slate-800 bg-white"
                          />
                        ) : (
                          <p className="font-extrabold text-emerald-700"><Activity className="w-4 h-4 inline-block text-emerald-500 mr-1 align-text-bottom" /> {player.goals_scored || 0}</p>
                        )}
                      </div>
                      <div className="bg-slate-50/50 p-1.5 rounded-lg border border-slate-100/40">
                        <p className="text-[9px] text-slate-400 font-bold uppercase mb-0.5">GD</p>
                        <p className={`font-extrabold ${player.goal_difference > 0 ? 'text-emerald-600' : player.goal_difference < 0 ? 'text-rose-600' : 'text-slate-655'}`}>
                          {player.goal_difference > 0 ? '+' : ''}{player.goal_difference || 0}
                        </p>
                      </div>
                    </div>

                    {/* Points Details Row */}
                    <div className="grid grid-cols-2 gap-2 mt-2 text-center text-xs font-mono">
                      <div className="bg-slate-50/50 p-1.5 rounded-lg border border-slate-100/40">
                        <p className="text-[9px] text-slate-400 font-bold uppercase mb-0.5">Change</p>
                        {hasTotal && discrepancy !== null ? (
                          <span className={`font-black text-[10px] ${
                            discrepancy === 0 
                              ? 'text-emerald-600' 
                              : discrepancy > 0 
                              ? 'text-amber-600' 
                              : 'text-rose-600'
                          }`}>
                            {discrepancy === 0 ? '0' : (discrepancy > 0 ? `+${discrepancy}` : discrepancy)}
                          </span>
                        ) : loadingTotals ? (
                          <div className="animate-spin rounded-full h-2.5 w-2.5 border-b-2 border-amber-500 mx-auto my-0.5"></div>
                        ) : (
                          <span className="text-slate-400 font-bold">-</span>
                        )}
                      </div>
                      <div className="bg-slate-50/50 p-1.5 rounded-lg border border-slate-100/40">
                        <p className="text-[9px] text-slate-400 font-bold uppercase mb-0.5">Total</p>
                        {hasTotal ? (
                          <span className={`font-black text-[10px] ${totalPoints > 0 ? 'text-emerald-650' : totalPoints < 0 ? 'text-rose-650' : 'text-slate-700'}`}>
                            {totalPoints > 0 ? '+' : ''}{totalPoints}
                          </span>
                        ) : loadingTotals ? (
                          <div className="animate-spin rounded-full h-2.5 w-2.5 border-b-2 border-amber-500 mx-auto my-0.5"></div>
                        ) : (
                          <span className="text-slate-400 font-bold">-</span>
                        )}
                      </div>
                    </div>

                    {/* Additional Stats Row */}
                    <div className="grid grid-cols-3 gap-2 mt-2 text-center text-xs font-mono">
                      <div className="bg-slate-50/50 p-1.5 rounded-lg border border-slate-100/40 col-span-2">
                        <p className="text-[9px] text-slate-400 font-bold uppercase mb-0.5">W-D-L</p>
                        <p className="font-extrabold text-[10px]">
                          <span className="text-emerald-600">{player.wins}</span>-
                          <span className="text-slate-400">{player.draws}</span>-
                          <span className="text-rose-600">{player.losses}</span>
                        </p>
                      </div>
                      <div className="bg-slate-50/50 p-1.5 rounded-lg border border-slate-100/40">
                        <p className="text-[9px] text-slate-400 font-bold uppercase mb-0.5">Clean Sheets</p>
                        {editMode ? (
                          <input
                            type="number"
                            value={getPlayerValue(player, 'clean_sheets')}
                            onChange={(e) => updatePlayerValue(player.id, 'clean_sheets', e.target.value === '' ? '' : parseInt(e.target.value))}
                            onBlur={(e) => {
                              const val = parseInt(e.target.value);
                              if (isNaN(val)) {
                                updatePlayerValue(player.id, 'clean_sheets', 0);
                              }
                            }}
                            className="w-full px-1 py-0.5 text-[11px] border border-slate-300 rounded text-center text-slate-800 bg-white"
                          />
                        ) : (
                          <p className="font-extrabold text-slate-800">{player.clean_sheets || 0}</p>
                        )}
                      </div>
                    </div>

                    {/* Mobile Rating Preview */}
                    {editMode && hasEdits && predictions.starRatingChanged && (
                      <div className="mt-2.5 p-2 bg-gradient-to-r from-purple-50 to-blue-50 rounded-lg border border-purple-200 text-[10px] flex justify-between items-center font-mono">
                        <span className="font-bold text-slate-700 uppercase">Star Rating Change:</span>
                        <span className="font-black text-slate-800">
                          {predictions.oldStarRating}<Star className="w-4 h-4 inline-block text-amber-400 fill-amber-400 mr-1 align-text-bottom" /> &rarr; {predictions.newStarRating}<Star className="w-4 h-4 inline-block text-amber-400 fill-amber-400 mr-1 align-text-bottom" />
                        </span>
                      </div>
                    )}

                    {/* Expanded breakdown for mobile */}
                    {isExpanded && matchdayStats.has(player.id) && (
                      <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
                        <h4 className="text-[10px] font-black text-slate-800 uppercase tracking-wider mb-2 font-mono">Matchday Log</h4>
                        {matchdayStats.get(player.id)!.length === 0 ? (
                          <p className="text-[10px] text-slate-400 font-bold uppercase text-center py-2 font-mono">No completed matches</p>
                        ) : (
                          <div className="space-y-2 max-h-60 overflow-y-auto pr-1 font-mono">
                            {matchdayStats.get(player.id)!.map((match, idx) => (
                              <div key={idx} className="bg-slate-50/60 p-2.5 rounded-lg border border-slate-100 text-[11px] space-y-1">
                                <div className="flex justify-between items-center font-bold">
                                  <span className="inline-flex items-center px-1.5 py-0.2 bg-slate-800 text-amber-400 border border-slate-900 rounded text-[9px]">R{match.matchday}</span>
                                  <span className={`px-1.5 py-0.2 rounded text-[9px] font-black border ${
                                    match.points > 0 
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200/50' 
                                      : match.points < 0 
                                      ? 'bg-rose-50 text-rose-700 border-rose-200/50' 
                                      : 'bg-slate-50 text-slate-600 border-slate-200/50'
                                  }`}>{match.points > 0 ? '+' : ''}{match.points} pts</span>
                                </div>
                                <div className="flex justify-between items-center text-slate-700">
                                  <span>
                                    {match.player_side === 'home' ? (
                                      <>
                                        <span className="font-extrabold">{match.home_player_name}</span>
                                        <span className="text-slate-400 mx-1">vs</span>
                                        <span className="text-slate-500">{match.away_player_name}</span>
                                      </>
                                    ) : (
                                      <>
                                        <span className="text-slate-500">{match.home_player_name}</span>
                                        <span className="text-slate-400 mx-1">vs</span>
                                        <span className="font-extrabold">{match.away_player_name}</span>
                                      </>
                                    )}
                                  </span>
                                  <span className="font-black text-slate-800">{match.goals_scored}-{match.goals_conceded}</span>
                                </div>
                                <div className="text-[9px] text-slate-400 uppercase font-semibold">
                                  {match.home_team_name} vs {match.away_team_name}
                                </div>
                              </div>
                            ))}
                            
                            <div className="flex justify-between items-center bg-slate-100 p-2 rounded-lg border border-slate-200/60 font-black text-xs">
                              <span className="uppercase text-[9px] text-slate-400">Total Points:</span>
                              <span className={matchdayStats.get(player.id)!.reduce((sum, m) => sum + m.points, 0) > 0 ? 'text-emerald-600' : matchdayStats.get(player.id)!.reduce((sum, m) => sum + m.points, 0) < 0 ? 'text-rose-600' : 'text-slate-700'}>
                                {matchdayStats.get(player.id)!.reduce((sum, m) => sum + m.points, 0) > 0 ? '+' : ''}
                                {matchdayStats.get(player.id)!.reduce((sum, m) => sum + m.points, 0)} pts
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

  );
              })
            )}
          </div>

          {/* Pagination Controls */}
          {filteredPlayers.length > 0 && (
            <div className="px-5 py-4 border-t border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row items-center justify-between gap-4 font-mono text-xs">
              <div className="text-slate-500 text-[11px] font-bold uppercase tracking-wider flex items-center gap-2">
                <span>
                  Showing <span className="text-slate-800 font-extrabold">{startIndex + 1}</span> to{' '}
                  <span className="text-slate-800 font-extrabold">{endIndex}</span> of{' '}
                  <span className="text-slate-800 font-extrabold">{filteredPlayers.length}</span> players
                </span>
                {loadingTotals && (
                  <span className="inline-flex items-center gap-1.5 text-[10px] text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                    <span className="animate-spin rounded-full h-2 w-2 border-b border-amber-600"></span>
                    Loading page totals...
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Page Size Selector */}
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-slate-400 font-bold uppercase">Per page:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    className="bg-white border border-slate-200/80 rounded-lg px-2 py-1 text-xs font-bold text-slate-700 focus:outline-none focus:ring-1 focus:ring-amber-500 cursor-pointer"
                  >
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>

                {/* Page Navigation Buttons */}
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setCurrentPage(1)}
                    disabled={safeCurrentPage === 1}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    title="First Page"
                  >
                    <ChevronsLeft className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={safeCurrentPage === 1}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    title="Previous Page"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <span className="px-3 py-1 text-[11px] font-bold text-slate-700 bg-white border border-slate-200/60 rounded-lg">
                    Page <span className="text-slate-900 font-extrabold">{safeCurrentPage}</span> of{' '}
                    <span className="text-slate-900 font-extrabold">{totalPages}</span>
                  </span>

                  <button
                    onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                    disabled={safeCurrentPage === totalPages}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    title="Next Page"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setCurrentPage(totalPages)}
                    disabled={safeCurrentPage === totalPages}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    title="Last Page"
                  >
                    <ChevronsRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {filteredPlayers.length === 0 && (
          <div className="text-center py-16 bg-white rounded-2xl shadow-xl mt-6 font-mono">
            <svg className="w-20 h-20 mx-auto text-slate-300 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4" />
            </svg>
            <h3 className="text-xl font-bold text-slate-800 uppercase tracking-wider mb-2">No Players Found</h3>
            <p className="text-[10px] text-slate-400 uppercase font-semibold">Try adjusting your search criteria</p>
          </div>
        )}

        {/* Summary Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-6">
          <div className="console-card bg-white border border-slate-200/60 rounded-xl p-5 shadow-sm hover:border-amber-400/40 hover:shadow-md transition-all duration-200 font-mono">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] text-slate-550 font-mono font-extrabold uppercase tracking-wider">Total Players</p>
                <p className="text-2xl font-black text-slate-800 mt-1">{filteredPlayers.length}</p>
              </div>
              <div className="w-10 h-10 bg-amber-50 border border-amber-100 rounded-xl flex items-center justify-center flex-shrink-0">
                <svg className="w-5 h-5 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
              </div>
            </div>
          </div>

          <div className="console-card bg-white border border-slate-200/60 rounded-xl p-5 shadow-sm hover:border-amber-400/40 hover:shadow-md transition-all duration-200 font-mono">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] text-slate-550 font-mono font-extrabold uppercase tracking-wider">Total Goals</p>
                <p className="text-2xl font-black text-slate-800 mt-1">
                  {filteredPlayers.reduce((sum, p) => sum + (p.goals_scored || 0), 0)}
                </p>
              </div>
              <div className="w-10 h-10 bg-amber-50 border border-amber-100 rounded-xl flex items-center justify-center flex-shrink-0 font-mono">
                <span className="text-lg"><Activity className="w-4 h-4 inline-block text-emerald-500 mr-1 align-text-bottom" /></span>
              </div>
            </div>
          </div>

          <div className="console-card bg-white border border-slate-200/60 rounded-xl p-5 shadow-sm hover:border-amber-400/40 hover:shadow-md transition-all duration-200 font-mono">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] text-slate-550 font-mono font-extrabold uppercase tracking-wider">Total Matches</p>
                <p className="text-2xl font-black text-slate-800 mt-1">
                  {filteredPlayers.reduce((sum, p) => sum + (p.matches_played || 0), 0)}
                </p>
              </div>
              <div className="w-10 h-10 bg-amber-50 border border-amber-100 rounded-xl flex items-center justify-center flex-shrink-0">
                <svg className="w-5 h-5 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
            </div>
          </div>

          <div className="console-card bg-white border border-slate-200/60 rounded-xl p-5 shadow-sm hover:border-amber-400/40 hover:shadow-md transition-all duration-200 font-mono">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] text-slate-550 font-mono font-extrabold uppercase tracking-wider">Clean Sheets</p>
                <p className="text-2xl font-black text-slate-800 mt-1">
                  {filteredPlayers.reduce((sum, p) => sum + (p.clean_sheets || 0), 0)}
                </p>
              </div>
              <div className="w-10 h-10 bg-amber-50 border border-amber-100 rounded-xl flex items-center justify-center flex-shrink-0 font-mono">
                <GloveIcon className="w-5 h-5" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  
    </AuthGuard>
  );
}
