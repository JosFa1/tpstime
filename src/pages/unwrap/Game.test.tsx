import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Game } from './Game';

jest.mock('react-router-dom', () => ({ Link: 'a' }), { virtual: true });

it('starts the visible timer on play and shows equal scores with the same place', async () => {
  jest.useFakeTimers();
  const oldCreate = URL.createObjectURL;
  const oldRevoke = URL.revokeObjectURL;
  URL.createObjectURL = jest.fn(() => 'blob:clue');
  URL.revokeObjectURL = jest.fn();
  const state = {
    status: 'active', round: 'demo', timerTime: '2026-12-01T13:00:00Z',
    serverTime: '2026-12-01T13:00:00Z', closesAt: '2026-12-02T05:00:00Z',
    hidden: false, canShowName: true, fullBoard: false, play: null, board: [
      { name: 'Sam', guesses: 2, rank: 1, tied: true, elapsedSeconds: 12 },
      { name: 'Anonymous', guesses: 2, rank: 1, tied: true, elapsedSeconds: 12 },
      { name: 'Avery', guesses: 3, rank: 3, tied: false, elapsedSeconds: 5 },
    ],
  };
  const request = jest.fn(async (action: string) =>
    (action === 'clue' ? { blob: async () => new Blob(['pixels']) } :
      { json: async () => action === 'start' ? { ...state, play: {
        guesses: 0, solved: false, fullyRevealed: false,
        startedAt: state.timerTime, elapsedSeconds: null,
      } } : state }) as Response);
  try {
    const { unmount } = render(<Game request={request} />);
    const board = await screen.findByRole('region', { name: 'Today’s leaderboard' });
    expect(within(board).getAllByRole('listitem').map(row => row.getAttribute('value'))).toEqual(['1', '1', '3']);
    expect(within(board).getAllByText('Tied')).toHaveLength(2);
    expect(screen.queryByRole('timer')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start today’s puzzle' })); });
    expect(screen.getByRole('timer')).toHaveTextContent('0:00');
    act(() => { jest.advanceTimersByTime(2000); });
    expect(screen.getByRole('timer')).toHaveTextContent('0:02');
    unmount();
  } finally {
    URL.createObjectURL = oldCreate;
    URL.revokeObjectURL = oldRevoke;
    jest.useRealTimers();
  }
});
