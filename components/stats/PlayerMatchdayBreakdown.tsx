'use client';

import React from 'react';
import { BarChart2, Trophy } from 'lucide-react';
import {
  formatSignedNumber,
  getMatchdayDisplayValues,
  groupMatchdayStatsByTournament,
  MatchdayStatEntry,
  sumMatchdayPoints,
} from '@/lib/utils/matchday-breakdown';

interface PlayerMatchdayBreakdownProps {
  playerName: string;
  matches: MatchdayStatEntry[];
  variant: 'desktop' | 'mobile';
  isOverallView?: boolean;
  activeTournamentName?: string | null;
  emptyText?: string;
  totalLabel?: string;
  showTeamNames?: boolean;
}

const getOppCategoryBadgeClass = (oppCatName: string) => {
  if (oppCatName.includes('RED')) return 'bg-rose-50 text-rose-700 border-rose-200';
  if (oppCatName.includes('BLACK')) return 'bg-slate-900 text-white border-slate-800';
  if (oppCatName.includes('BLUE')) return 'bg-blue-50 text-blue-700 border-blue-200';
  return 'bg-slate-100 text-slate-700 border-slate-300';
};

const getTotalBadgeClass = (total: number) => {
  if (total > 0) return 'bg-emerald-50 text-emerald-700 border-emerald-300';
  if (total < 0) return 'bg-rose-50 text-rose-700 border-rose-300';
  return 'bg-slate-50 text-slate-600 border-slate-300';
};

const getPointsPillClass = (points: number, isNull: boolean) => {
  if (isNull) return 'bg-slate-50 text-slate-400 border-slate-200/50';
  if (points > 0) return 'bg-emerald-50 text-emerald-700 border-emerald-200/50';
  if (points < 0) return 'bg-rose-50 text-rose-700 border-rose-200/50';
  return 'bg-slate-50 text-slate-600 border-slate-200/50';
};

export default function PlayerMatchdayBreakdown({
  playerName,
  matches,
  variant,
  isOverallView = false,
  activeTournamentName = null,
  emptyText = 'No completed matches in this range',
  totalLabel = 'Total Points:',
  showTeamNames = true,
}: PlayerMatchdayBreakdownProps) {
  const groups = groupMatchdayStatsByTournament(matches, activeTournamentName);
  const showTournamentHeaders = isOverallView || groups.length > 1;
  const totalPoints = sumMatchdayPoints(matches);

  if (variant === 'mobile') {
    return (
      <div className="mt-3 pt-3 border-t border-slate-100 space-y-2 font-mono">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h4 className="text-[10px] font-black text-slate-800 uppercase tracking-wider">
            Matchday Log
          </h4>
          {showTournamentHeaders && groups.length > 0 ? (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 text-[9px] font-bold uppercase">
              {groups.length} {groups.length === 1 ? 'Tournament' : 'Tournaments'}
            </span>
          ) : (
            (activeTournamentName || groups[0]?.tournamentName) && (
              <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-bold uppercase truncate max-w-[160px]">
                {activeTournamentName || groups[0]?.tournamentName}
              </span>
            )
          )}
        </div>

        {matches.length === 0 ? (
          <p className="text-[10px] text-slate-400 font-bold uppercase text-center py-2">
            {emptyText}
          </p>
        ) : (
          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {groups.map((group) => (
              <div key={group.tournamentId} className="space-y-1.5">
                {showTournamentHeaders && (
                  <div className="flex items-center justify-between px-2 py-1 rounded-lg bg-slate-800 text-amber-400 text-[9px] font-black uppercase tracking-wider">
                    <span className="inline-flex items-center gap-1 truncate">
                      <Trophy className="w-3 h-3 flex-shrink-0" />
                      {group.tournamentName}
                    </span>
                    <span className="flex-shrink-0 ml-2">
                      {formatSignedNumber(group.totalPoints)} pts
                    </span>
                  </div>
                )}

                {group.matches.map((match, idx) => {
                  const display = getMatchdayDisplayValues(match);
                  const oppCatName = (
                    match.opponent_category ||
                    (match.player_side === 'home' ? match.away_category : match.home_category) ||
                    'RED'
                  )
                    .toUpperCase()
                    .replace(/^CAT_/i, '')
                    .trim();

                  return (
                    <div
                      key={`${match.fixture_id}-${idx}`}
                      className={`bg-slate-50/60 p-2.5 rounded-lg border border-slate-100 text-[11px] space-y-1 ${
                        display.isNull ? 'bg-amber-50/30 opacity-75' : ''
                      }`}
                    >
                      <div className="flex justify-between items-center font-bold gap-1.5 flex-wrap">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="inline-flex items-center px-1.5 py-0.5 bg-slate-800 text-amber-400 border border-slate-900 rounded text-[9px]">
                            R{match.matchday}
                          </span>
                          {display.isCoop && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8px] font-black bg-indigo-50 text-indigo-700 border border-indigo-200 uppercase">
                              CO-OP · {match.goals_scored}G
                            </span>
                          )}
                          {display.isNull && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8px] font-black bg-amber-50 text-amber-800 border border-amber-300 uppercase">
                              NULL / VOID
                            </span>
                          )}
                          {match.was_substitute && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8px] font-black bg-amber-50 text-amber-700 border border-amber-200 uppercase">
                              SUB
                            </span>
                          )}
                        </div>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-black border ${getPointsPillClass(
                            match.points,
                            display.isNull
                          )}`}
                        >
                          {display.isNull ? '0' : formatSignedNumber(match.points)} pts
                        </span>
                      </div>

                      <div className="flex justify-between items-center text-slate-700 gap-2">
                        <span className="truncate">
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
                        <span className="font-black text-slate-800 flex-shrink-0">
                          {display.homeGoals}-{display.awayGoals}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[9px] text-slate-400 uppercase font-semibold">
                        {showTeamNames && (match.home_team_name || match.away_team_name) ? (
                          <span className="truncate">
                            {match.home_team_name} vs {match.away_team_name}
                          </span>
                        ) : (
                          <span />
                        )}
                        <span className="flex-shrink-0 text-slate-500">
                          vs {oppCatName} · GD{' '}
                          {display.isNull ? '-' : formatSignedNumber(display.goalDifference)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}

            <div className="flex justify-between items-center bg-slate-100 p-2 rounded-lg border border-slate-200/60 font-black text-xs">
              <span className="uppercase text-[9px] text-slate-500">{totalLabel}</span>
              <span
                className={
                  totalPoints > 0
                    ? 'text-emerald-600'
                    : totalPoints < 0
                    ? 'text-rose-600'
                    : 'text-slate-700'
                }
              >
                {formatSignedNumber(totalPoints)} pts
              </span>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="console-card bg-white border border-slate-200/60 rounded-xl p-5 shadow-inner font-mono">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4 border-b border-slate-100 pb-2">
        <div className="flex items-center gap-2">
          <BarChart2 className="w-4 h-4 text-slate-500" />
          <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
            Matchday Breakdown - {playerName}
          </h4>
        </div>
        {showTournamentHeaders && groups.length > 0 ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-bold uppercase">
            Grouped by Tournament ({groups.length})
          </span>
        ) : (
          (activeTournamentName || groups[0]?.tournamentName) && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold uppercase">
              <Trophy className="w-3 h-3" />
              {activeTournamentName || groups[0]?.tournamentName}
            </span>
          )
        )}
      </div>

      {matches.length === 0 ? (
        <div className="text-center py-6 text-slate-400">
          <p className="text-[10px] font-bold uppercase">{emptyText}</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-100 text-center font-mono">
            <thead className="bg-slate-50/50 border-b border-slate-100 text-[9px] text-slate-500 font-extrabold uppercase tracking-wider">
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
              {groups.map((group) => (
                <React.Fragment key={group.tournamentId}>
                  {showTournamentHeaders && (
                    <tr className="bg-slate-100/80 border-t border-b border-slate-200/80">
                      <td colSpan={7} className="px-3 py-2 text-left">
                        <div className="flex items-center justify-between gap-3">
                          <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-800">
                            <Trophy className="w-3.5 h-3.5 text-amber-600" />
                            {group.tournamentName}
                            <span className="text-slate-500 font-bold">
                              ({group.validMatchesCount}{' '}
                              {group.validMatchesCount === 1 ? 'match' : 'matches'})
                            </span>
                          </span>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black border uppercase ${getTotalBadgeClass(
                              group.totalPoints
                            )}`}
                          >
                            Subtotal: {formatSignedNumber(group.totalPoints)} Pts
                          </span>
                        </div>
                      </td>
                    </tr>
                  )}

                  {group.matches.map((match, idx) => {
                    const display = getMatchdayDisplayValues(match);
                    const oppCatName = (
                      match.opponent_category ||
                      (match.player_side === 'home' ? match.away_category : match.home_category) ||
                      'RED'
                    )
                      .toUpperCase()
                      .replace(/^CAT_/i, '')
                      .trim();
                    const ptsReason = display.isNull
                      ? 'NULL / VOID (EXCLUDED - 0 Pts)'
                      : match.points_reason ||
                        `${
                          display.goalDifference > 0
                            ? 'WIN'
                            : display.goalDifference === 0
                            ? 'DRAW'
                            : 'LOSS'
                        } VS ${oppCatName} (${formatSignedNumber(match.points)} Pts)`;

                    return (
                      <tr
                        key={`${match.fixture_id}-${idx}`}
                        className={`hover:bg-slate-50/20 text-xs ${
                          display.isNull ? 'bg-amber-50/20 opacity-75' : ''
                        }`}
                      >
                        <td className="px-3 py-2.5 text-left whitespace-nowrap">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black border uppercase tracking-wider bg-slate-800 text-amber-400 border-slate-900">
                            R{match.matchday}
                          </span>
                          {display.isCoop && (
                            <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 uppercase">
                              CO-OP
                            </span>
                          )}
                          {display.isNull && (
                            <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-300 uppercase">
                              NULL / VOID
                            </span>
                          )}
                          {match.was_substitute && (
                            <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200/50 uppercase">
                              SUB
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-left">
                          <div className="text-slate-800 font-medium">
                            {match.player_side === 'home' ? (
                              <>
                                <span className="font-extrabold text-slate-800">
                                  {match.home_player_name}
                                </span>
                                <span className="text-[9px] text-slate-400 font-bold ml-0.5">
                                  (H)
                                </span>
                                <span className="text-slate-400 mx-1.5 font-bold">vs</span>
                                <span className="text-slate-500">{match.away_player_name}</span>
                                <span className="text-[9px] text-slate-400 font-bold ml-0.5">
                                  (A)
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="text-slate-500">{match.home_player_name}</span>
                                <span className="text-[9px] text-slate-400 font-bold ml-0.5">
                                  (H)
                                </span>
                                <span className="text-slate-400 mx-1.5 font-bold">vs</span>
                                <span className="font-extrabold text-slate-800">
                                  {match.away_player_name}
                                </span>
                                <span className="text-[9px] text-slate-400 font-bold ml-0.5">
                                  (A)
                                </span>
                              </>
                            )}
                            {showTeamNames &&
                              (match.home_team_name || match.away_team_name) && (
                                <div className="text-[9px] text-slate-400 font-bold uppercase mt-0.5">
                                  {match.home_team_name} vs {match.away_team_name}
                                </div>
                              )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[9px] font-black border uppercase tracking-wider ${getOppCategoryBadgeClass(
                              oppCatName
                            )}`}
                          >
                            {oppCatName}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-bold text-slate-700 whitespace-nowrap">
                          <div>
                            {display.homeGoals} - {display.awayGoals}
                          </div>
                          {display.isCoop && (
                            <div className="text-[9px] text-indigo-600 font-bold mt-0.5">
                              Your Goals: {match.goals_scored}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              display.isNull
                                ? 'text-slate-400'
                                : display.goalDifference > 0
                                ? 'text-emerald-600 font-black'
                                : display.goalDifference < 0
                                ? 'text-rose-600 font-black'
                                : 'text-slate-500'
                            }`}
                          >
                            {display.isNull
                              ? '-'
                              : formatSignedNumber(display.goalDifference)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-extrabold border ${
                              display.isNull
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {ptsReason}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black border ${getPointsPillClass(
                              match.points,
                              display.isNull
                            )}`}
                          >
                            {display.isNull ? '0' : formatSignedNumber(match.points)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-200 bg-slate-50/50 font-black text-xs text-slate-800">
              <tr>
                <td
                  colSpan={6}
                  className="px-3 py-3 text-right uppercase tracking-wider font-extrabold text-[10px] text-slate-500"
                >
                  {totalLabel}
                </td>
                <td className="px-3 py-3">
                  <span
                    className={`inline-flex items-center px-3 py-1 rounded-xl text-xs font-black border uppercase tracking-wider ${getTotalBadgeClass(
                      totalPoints
                    )}`}
                  >
                    {formatSignedNumber(totalPoints)}
                  </span>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
