'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import PlayerPhoto from '@/components/PlayerPhoto';
import {
  calculateSubstitutionPenalty,
  getSidePlayerEntries,
  getSubstitutionCandidatePlayers,
  getSubstitutionCategoryBadgeClass,
  SubstitutionPlayerInfo,
} from '@/lib/tournament/fixture-substitution';

interface FixtureSubstitutionModalProps {
  isOpen: boolean;
  matchups: any[];
  matchupIndex: number | null;
  side: 'home' | 'away' | null;
  teamName?: string;
  squadPlayers: SubstitutionPlayerInfo[];
  isTripleThreat: boolean;
  isSaving: boolean;
  onClose: () => void;
  onConfirm: (payload: {
    slotIndex: number;
    newPlayer: SubstitutionPlayerInfo;
    penaltyGoals: number;
  }) => void | Promise<void>;
}

export default function FixtureSubstitutionModal({
  isOpen,
  matchups,
  matchupIndex,
  side,
  teamName,
  squadPlayers,
  isTripleThreat,
  isSaving,
  onClose,
  onConfirm,
}: FixtureSubstitutionModalProps) {
  const [slotIndex, setSlotIndex] = useState(0);
  const [selectedPlayerId, setSelectedPlayerId] = useState('');
  const [penaltyGoals, setPenaltyGoals] = useState(2);

  useEffect(() => {
    if (isOpen) {
      setSlotIndex(0);
      setSelectedPlayerId('');
      setPenaltyGoals(2);
    }
  }, [isOpen, matchupIndex, side]);

  const matchup = matchupIndex !== null ? matchups[matchupIndex] : null;

  const squadLookup = useMemo(() => {
    const byId = new Map<string, SubstitutionPlayerInfo>();
    const byName = new Map<string, SubstitutionPlayerInfo>();
    squadPlayers.forEach((p) => {
      const pid = String(p?.player_id || '').trim();
      const pname = String(p?.player_name || (p as any)?.name || '').trim();
      const normalized = { ...p, player_id: pid, player_name: pname || pid };
      if (pid) byId.set(pid, normalized);
      if (pname) byName.set(pname.toLowerCase(), normalized);
    });
    return { byId, byName };
  }, [squadPlayers]);

  const sideInfo = useMemo(() => {
    if (!matchup || !side) return null;
    const { ids, names } = getSidePlayerEntries(matchup, side);
    const safeSlot = Math.min(Math.max(0, slotIndex), Math.max(0, ids.length - 1));
    const isHome = side === 'home';
    const currentPlayerId =
      ids[safeSlot] || String((isHome ? matchup.home_player_id : matchup.away_player_id) || '');
    const currentPlayerName =
      names[safeSlot] || String((isHome ? matchup.home_player_name : matchup.away_player_name) || '');
    const currentMatch =
      squadLookup.byId.get(currentPlayerId) ||
      (currentPlayerName ? squadLookup.byName.get(currentPlayerName.toLowerCase()) : undefined);

    return {
      ids,
      names,
      safeSlot,
      currentPlayerId,
      currentPlayerName,
      currentMatch,
      currentCategory: currentMatch?.category,
    };
  }, [matchup, side, slotIndex, squadLookup]);

  const candidates = useMemo(() => {
    if (!isOpen || matchupIndex === null || !side) return [];
    return getSubstitutionCandidatePlayers({
      matchups,
      targetMatchupIndex: matchupIndex,
      side,
      squadPlayers,
      isTripleThreat,
    });
  }, [isOpen, matchups, matchupIndex, side, squadPlayers, isTripleThreat]);

  useEffect(() => {
    if (!isOpen || !selectedPlayerId || !sideInfo) return;
    const selected =
      candidates.find((c) => c.player_id === selectedPlayerId) ||
      squadLookup.byId.get(selectedPlayerId);
    if (!selected) return;
    setPenaltyGoals(calculateSubstitutionPenalty(sideInfo.currentCategory, selected.category));
  }, [isOpen, selectedPlayerId, sideInfo, candidates, squadLookup]);

  if (!isOpen || matchupIndex === null || !side || !matchup || !sideInfo) {
    return null;
  }

  const selectedPlayer =
    candidates.find((c) => c.player_id === selectedPlayerId) ||
    squadLookup.byId.get(selectedPlayerId);

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
      <div className="console-card bg-white border border-slate-200/60 rounded-2xl sm:rounded-3xl shadow-xl max-w-md w-full max-h-[calc(100vh-2rem)] sm:max-h-[90vh] flex flex-col my-auto font-mono overflow-hidden">
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-slate-100 shrink-0">
          <div>
            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              🔁 Substitute Player
            </h3>
            {teamName && (
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-0.5 truncate">
                {teamName} ({side === 'home' ? 'Home' : 'Away'})
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <svg className="w-5 h-5 sm:w-6 sm:h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 overscroll-contain space-y-4">
          <div className="space-y-3 font-mono text-xs">
            {sideInfo.ids.length > 1 && (
              <div>
                <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Select Player to Sub Out (Co-op 2v2)
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {sideInfo.ids.map((pid, sIdx) => (
                    <button
                      key={`sub-slot-${pid}-${sIdx}`}
                      type="button"
                      onClick={() => {
                        setSlotIndex(sIdx);
                        setSelectedPlayerId('');
                      }}
                      className={`no-console-override px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                        sideInfo.safeSlot === sIdx
                          ? 'bg-amber-50 border-amber-400 text-amber-950 font-black'
                          : 'bg-slate-50 border-slate-200 text-slate-700 font-bold hover:border-slate-300'
                      }`}
                    >
                      <span className="block text-[9px] text-slate-400 uppercase">Slot {sIdx + 1}</span>
                      <span className="truncate block text-xs">{sideInfo.names[sIdx] || pid}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-slate-50 border border-slate-200 p-3 rounded-xl flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <PlayerPhoto
                  photoUrl={sideInfo.currentMatch?.photo_url ?? undefined}
                  playerName={sideInfo.currentPlayerName}
                  size={40}
                  shape="circle"
                  posXCircle={sideInfo.currentMatch?.photo_position_x_circle ?? undefined}
                  posYCircle={sideInfo.currentMatch?.photo_position_y_circle ?? undefined}
                  scaleCircle={sideInfo.currentMatch?.photo_scale_circle ?? undefined}
                  className="border border-slate-300 flex-shrink-0"
                />
                <div className="flex flex-col min-w-0">
                  <span className="text-slate-400 uppercase tracking-wider text-[9px] font-bold">Subbing Out</span>
                  <span className="font-extrabold text-slate-900 truncate text-sm">
                    {sideInfo.currentPlayerName || 'Unknown'}
                  </span>
                  {sideInfo.currentCategory && (
                    <span
                      className={`inline-block text-[8px] uppercase tracking-wider px-1.5 py-0.2 rounded border self-start mt-0.5 ${getSubstitutionCategoryBadgeClass(
                        sideInfo.currentCategory
                      )}`}
                    >
                      {sideInfo.currentCategory}
                    </span>
                  )}
                </div>
              </div>
              <span className="px-2 py-1 bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold rounded-lg uppercase whitespace-nowrap">
                OFF 🛑
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
              Select Replacement Player
            </label>
            {candidates.length === 0 ? (
              <div className="p-4 bg-slate-50 border border-dashed border-slate-200 rounded-xl text-center text-xs text-slate-500">
                No other teammates found for this squad.
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {candidates.map((player) => {
                  const isSelected = selectedPlayerId === player.player_id;
                  const category = player.category || 'realplayer';
                  return (
                    <div
                      key={player.player_id}
                      onClick={() => setSelectedPlayerId(player.player_id)}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border cursor-pointer transition-all ${
                        isSelected
                          ? 'bg-amber-50 border-amber-400 shadow-sm'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <PlayerPhoto
                          photoUrl={player.photo_url ?? undefined}
                          playerName={player.player_name}
                          size={36}
                          shape="circle"
                          posXCircle={player.photo_position_x_circle ?? undefined}
                          posYCircle={player.photo_position_y_circle ?? undefined}
                          scaleCircle={player.photo_scale_circle ?? undefined}
                          className="border border-slate-300 flex-shrink-0"
                        />
                        <div className="flex flex-col min-w-0">
                          <span className="font-extrabold text-xs text-slate-900 truncate">
                            {player.player_name}
                          </span>
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span
                              className={`inline-block text-[8px] uppercase tracking-wider px-1.5 py-0.2 rounded border ${getSubstitutionCategoryBadgeClass(
                                category
                              )}`}
                            >
                              {category}
                            </span>
                            {player.assignedModeLabel && (
                              <span className="inline-block text-[8px] uppercase tracking-wider px-1.5 py-0.2 rounded border bg-indigo-50 text-indigo-700 border-indigo-200 font-bold">
                                In {player.assignedModeLabel}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {isSelected && (
                        <span className="text-amber-600 font-bold text-[10px] uppercase bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-lg whitespace-nowrap shrink-0">
                          Selected ✓
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {selectedPlayerId && (
              <div className="mt-3 p-3 bg-orange-50 border border-orange-200 rounded-xl font-mono text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-orange-900 uppercase tracking-wider text-[10px]">
                    <AlertTriangle className="w-3 h-3 inline text-orange-500 mr-1" /> Extra Goals to Opponent
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPenaltyGoals(Math.max(0, penaltyGoals - 1))}
                      className="w-7 h-7 bg-white border border-orange-300 text-orange-900 rounded-lg font-extrabold hover:bg-orange-100 transition-all flex items-center justify-center text-sm shadow-2xs cursor-pointer"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min="0"
                      value={penaltyGoals}
                      onChange={(e) => setPenaltyGoals(Math.max(0, parseInt(e.target.value) || 0))}
                      className="w-12 px-1 py-1 bg-white border border-orange-300 rounded-lg text-center font-black text-sm text-orange-900 focus:ring-2 focus:ring-orange-500/20"
                    />
                    <button
                      type="button"
                      onClick={() => setPenaltyGoals(penaltyGoals + 1)}
                      className="w-7 h-7 bg-white border border-orange-300 text-orange-900 rounded-lg font-extrabold hover:bg-orange-100 transition-all flex items-center justify-center text-sm shadow-2xs cursor-pointer"
                    >
                      +
                    </button>
                    <span className="text-[10px] font-bold text-orange-700 ml-1">Goals</span>
                  </div>
                </div>
                <p className="text-[9px] text-orange-500 mt-1.5 font-bold uppercase tracking-wider leading-relaxed">
                  You can edit/decrease this extra goals penalty (e.g. 0, 1, 2, etc.).
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="flex gap-3 p-4 sm:p-5 border-t border-slate-100 shrink-0 bg-slate-50/50">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl font-mono font-bold text-xs uppercase tracking-wider transition-all cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              if (!selectedPlayer) return;
              onConfirm({
                slotIndex: sideInfo.safeSlot,
                newPlayer: selectedPlayer,
                penaltyGoals,
              });
            }}
            disabled={!selectedPlayer || isSaving}
            className="flex-1 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white border border-slate-900 rounded-xl font-mono font-bold text-xs uppercase tracking-wider transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {isSaving ? 'Substituting...' : selectedPlayer ? 'Confirm Substitution' : 'Select Player First'}
          </button>
        </div>
      </div>
    </div>
  );
}
