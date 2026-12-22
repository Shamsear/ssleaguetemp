'use client';

import { BarChart2, Calendar, Globe, Lightbulb, Trophy, Target } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useTournamentContext } from '@/contexts/TournamentContext';
import { useRouter } from 'next/navigation';
import { useTournament } from '@/hooks/useTournaments';
import TournamentSelector from '@/components/TournamentSelector';
import TeamStatistics from '@/components/team/TeamStatistics';
import AuthGuard from '@/components/auth/AuthGuard';

export default function TeamStatisticsPage() {
  const { user, loading: authLoading } = useAuth();
  const { selectedTournamentId, seasonId, setSeasonId } = useTournamentContext();
  const router = useRouter();
  const [viewMode, setViewMode] = useState<'all' | 'season' | 'tournament'>('all');
  const [availableSeasons, setAvailableSeasons] = useState<Array<{ id: string; name: string }>>([]);
  
  const tournamentQuery = useTournament(selectedTournamentId);
  const selectedTournament = (tournamentQuery as any).data || (tournamentQuery as any).tournament;

  useEffect(() => {
    const loadSeasons = async () => {
      if (!user) return;
      try {
        const seasonsRes = await fetch('/api/seasons');
        const seasonsJson = await seasonsRes.json();
        const seasonsList = seasonsJson.data || seasonsJson.seasons || [];
        setAvailableSeasons(
          seasonsList.map((s: any) => ({
            id: s.id,
            name: s.name || s.season_name || s.id,
          }))
        );

        if (!seasonId) {
          const active = seasonsList.filter((s: any) => s.status === 'active' || s.is_active === true);
          if (active.length > 0) {
            setSeasonId(active[0].id);
          } else if (seasonsList.length > 0) {
            setSeasonId(seasonsList[0].id);
          }
        }
      } catch (err) {
        console.error('Error loading seasons for statistics:', err);
      }
    };
    loadSeasons();
  }, [user, seasonId, setSeasonId]);

  const effectiveSeasonId = selectedTournament?.season_id || seasonId || '';

  if (authLoading) {
    return (
      <div className="console-bg min-h-screen flex items-center justify-center relative">
        <div className="absolute top-0 left-0 right-0 h-96 bg-gradient-to-b from-[#D4AF37]/5 to-transparent pointer-events-none" />
        <div className="text-center font-mono relative z-10">
          <div className="w-12 h-12 border-4 border-[#D4AF37] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-[#D4AF37] text-sm uppercase tracking-wider font-bold">Loading Statistics...</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <AuthGuard requiredRole="team">
      <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-purple-50 py-8 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto space-y-6">
          {/* Page Header */}
          <div className="bg-white/90 backdrop-blur-md shadow-lg rounded-2xl p-6 border border-gray-100/20">
            <div className="flex items-center gap-3 mb-4">
              <span className="text-4xl"><BarChart2 className="w-8 h-8 text-blue-600" /></span>
              <div>
                <h1 className="text-3xl font-bold text-gray-900">Team Statistics</h1>
                <p className="text-sm text-gray-600">View your team's performance across tournaments and seasons</p>
              </div>
            </div>

            {/* View Mode Selector */}
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-sm font-semibold text-gray-700">View:</span>
              <button
                onClick={() => setViewMode('all')}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-lg font-medium transition-all text-sm ${
                  viewMode === 'all'
                    ? 'bg-[#0066FF] text-white shadow-md'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                <Globe className="w-4 h-4" /> All Time
              </button>
              <button
                onClick={() => setViewMode('season')}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-lg font-medium transition-all text-sm ${
                  viewMode === 'season'
                    ? 'bg-[#0066FF] text-white shadow-md'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                <Calendar className="w-4 h-4" /> By Season
              </button>
              <button
                onClick={() => setViewMode('tournament')}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-lg font-medium transition-all text-sm ${
                  viewMode === 'tournament'
                    ? 'bg-[#0066FF] text-white shadow-md'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                <Trophy className="w-4 h-4 text-amber-500 fill-amber-500" /> By Tournament
              </button>
            </div>
          </div>

          {/* Season Selector (only show when season mode is selected) */}
          {viewMode === 'season' && availableSeasons.length > 0 && (
            <div className="bg-white/90 backdrop-blur-md shadow-lg rounded-2xl p-6 border border-gray-100/20">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-3">
                  <Calendar className="w-6 h-6 text-blue-600" />
                  <h2 className="text-xl font-bold text-gray-900">Select Season</h2>
                </div>
                <select
                  value={seasonId || ''}
                  onChange={(e) => setSeasonId(e.target.value)}
                  className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-gray-800"
                >
                  {availableSeasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* Tournament Selector (only show when tournament mode is selected) */}
          {viewMode === 'tournament' && (
            <div className="bg-white/90 backdrop-blur-md shadow-lg rounded-2xl p-6 border border-gray-100/20">
              <div className="flex items-center gap-3 mb-4">
                <Target className="w-6 h-6 text-rose-500" />
                <h2 className="text-xl font-bold text-gray-900">Select Tournament</h2>
              </div>
              <TournamentSelector />
            </div>
          )}

          {/* Statistics Display */}
          {viewMode === 'all' && (
            <TeamStatistics 
              teamId={user.uid}
              seasonId={null}
              tournamentId={null}
            />
          )}

          {viewMode === 'season' && effectiveSeasonId && (
            <TeamStatistics 
              teamId={user.uid}
              seasonId={effectiveSeasonId}
              tournamentId={null}
            />
          )}

          {viewMode === 'tournament' && selectedTournamentId && (
            <TeamStatistics 
              teamId={user.uid}
              seasonId={effectiveSeasonId}
              tournamentId={selectedTournamentId}
            />
          )}

          {/* Info Card */}
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
            <div className="flex items-start gap-3">
              <span className="text-2xl"><Lightbulb className="w-5 h-5 text-amber-500" /></span>
              <div>
                <h3 className="text-sm font-semibold text-blue-800 mb-2">About Statistics</h3>
                <ul className="text-xs text-blue-700 space-y-1">
                  <li>• All Time: View your complete performance history</li>
                  <li>• By Season: Filter statistics for a specific season</li>
                  <li>• By Tournament: View detailed stats for individual tournaments</li>
                  <li>• Statistics are calculated from completed matches only</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AuthGuard>
  );
}
