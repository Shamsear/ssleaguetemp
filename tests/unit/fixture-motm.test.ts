import { describe, expect, it } from 'vitest';
import {
  buildMotmCandidates,
  findMotmDisplayInfo,
  getMatchupSidePlayers,
  resolveMotmPlayerName,
  resolveMotmUpdatePayload,
  type MotmMatchupLike,
} from '@/lib/tournament/fixture-motm';

const tripleThreatMatchups: MotmMatchupLike[] = [
  {
    home_player_id: 'sspslpsl0036',
    home_player_name: 'AASHIQ & SHINTO',
    home_player_ids: ['sspslpsl0036', 'sspslpsl0100'],
    home_player_names: ['AASHIQ', 'SHINTO'],
    away_player_id: 'sspslpsl0038',
    away_player_name: 'ABDUL ROUF & RIZWAN KP',
    away_player_ids: ['sspslpsl0038', 'sspslpsl0001'],
    away_player_names: ['ABDUL ROUF', 'RIZWAN KP'],
  },
  {
    home_player_id: 'sspslpsl0051',
    home_player_name: 'ANSAF PM',
    away_player_id: 'sspslpsl0088',
    away_player_name: 'AKHINESH',
  },
  {
    home_player_id: 'sspslpsl0052',
    home_player_name: 'NIHAL MK',
    away_player_id: 'sspslpsl0053',
    away_player_name: 'RAEES',
  },
  {
    home_player_id: 'sspslpsl0024',
    home_player_name: 'SHAMSEAR',
    away_player_id: 'sspslpsl0152',
    away_player_name: 'SALI',
  },
];

describe('fixture-motm helpers', () => {
  it('extracts both Co-op 2v2 players and 1v1 players for MOTM candidate grids', () => {
    const home = buildMotmCandidates(tripleThreatMatchups, 'home');
    const away = buildMotmCandidates(tripleThreatMatchups, 'away');

    expect(home.map((c) => [c.id, c.name, c.matchupIndex, c.playerIdx])).toEqual([
      ['sspslpsl0036', 'AASHIQ', 0, 0],
      ['sspslpsl0100', 'SHINTO', 0, 1],
      ['sspslpsl0051', 'ANSAF PM', 1, 0],
      ['sspslpsl0052', 'NIHAL MK', 2, 0],
      ['sspslpsl0024', 'SHAMSEAR', 3, 0],
    ]);

    expect(away.map((c) => [c.id, c.name, c.matchupIndex, c.playerIdx])).toEqual([
      ['sspslpsl0038', 'ABDUL ROUF', 0, 0],
      ['sspslpsl0001', 'RIZWAN KP', 0, 1],
      ['sspslpsl0088', 'AKHINESH', 1, 0],
      ['sspslpsl0053', 'RAEES', 2, 0],
      ['sspslpsl0152', 'SALI', 3, 0],
    ]);
  });

  it('skips empty IDs and falls back cleanly to scalar player fields', () => {
    expect(
      getMatchupSidePlayers(
        {
          home_player_id: ' ',
          home_player_ids: ['', ' sspslpsl0100 '],
          home_player_names: ['Missing', 'SHINTO'],
        },
        'home'
      )
    ).toEqual([{ id: 'sspslpsl0100', name: 'SHINTO', playerIdx: 1 }]);

    expect(
      getMatchupSidePlayers({ away_player_id: 'sspslpsl0152', away_player_name: null }, 'away')
    ).toEqual([{ id: 'sspslpsl0152', name: 'sspslpsl0152', playerIdx: 0 }]);
  });

  it('resolves MOTM player name for Co-op second partner and 1v1 players', () => {
    expect(resolveMotmPlayerName(tripleThreatMatchups, 'sspslpsl0100')).toBe('SHINTO');
    expect(resolveMotmPlayerName(tripleThreatMatchups, ' sspslpsl0001 ')).toBe('RIZWAN KP');
    expect(resolveMotmPlayerName(tripleThreatMatchups, 'sspslpsl0088')).toBe('AKHINESH');
    expect(resolveMotmPlayerName(tripleThreatMatchups, 'nonexistent')).toBeNull();
    expect(resolveMotmPlayerName(tripleThreatMatchups, null)).toBeNull();
  });

  it('identifies home vs away MOTM banner side for Co-op and name-fallback records', () => {
    expect(findMotmDisplayInfo(tripleThreatMatchups, 'sspslpsl0100', 'SHINTO')).toEqual({
      isHome: true,
      matchedId: 'sspslpsl0100',
    });

    expect(findMotmDisplayInfo(tripleThreatMatchups, 'sspslpsl0001', 'RIZWAN KP')).toEqual({
      isHome: false,
      matchedId: 'sspslpsl0001',
    });

    expect(findMotmDisplayInfo(tripleThreatMatchups, null, 'GAUTHAM KRISHNA ')).toEqual({
      isHome: false,
      matchedId: null,
    });
  });

  it('preserves existing MOTM on partial payloads and clears name when ID is cleared', () => {
    expect(
      resolveMotmUpdatePayload({
        existing_motm_player_id: 'sspslpsl0194',
        existing_motm_player_name: 'GAUTHAM KRISHNA ',
      })
    ).toEqual({
      hasMotmUpdate: false,
      motm_player_id: 'sspslpsl0194',
      motm_player_name: 'GAUTHAM KRISHNA ',
    });

    expect(
      resolveMotmUpdatePayload({
        motm_player_id: ' sspslpsl0051 ',
        motm_player_name: 'ANSAF PM',
        existing_motm_player_id: 'sspslpsl0194',
        existing_motm_player_name: 'GAUTHAM KRISHNA ',
      })
    ).toEqual({
      hasMotmUpdate: true,
      motm_player_id: 'sspslpsl0051',
      motm_player_name: 'ANSAF PM',
    });

    expect(
      resolveMotmUpdatePayload({
        motm_player_id: null,
        motm_player_name: 'STALE NAME',
        existing_motm_player_id: 'sspslpsl0194',
        existing_motm_player_name: 'GAUTHAM KRISHNA ',
      })
    ).toEqual({
      hasMotmUpdate: true,
      motm_player_id: null,
      motm_player_name: null,
    });
  });
});
