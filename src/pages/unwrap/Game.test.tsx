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
    action === 'clue' ? new Response('pixels') :
      new Response(JSON.stringify(action === 'start' ? { ...state, play: {
        guesses: 0, solved: false, fullyRevealed: false,
        startedAt: state.timerTime, elapsedSeconds: null,
      } } : state)));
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

it('flags one-guess solves through three seconds and hides them only in the current view', async () => {
  const request = jest.fn(async () => new Response(JSON.stringify({
    status: 'active', round: 'demo', hidden: false, canShowName: false, fullBoard: false, play: null,
    board: [
      { name: 'Lee', guesses: 1, elapsedSeconds: 0, rank: 1 },
      { name: 'Sam', guesses: 1, elapsedSeconds: 3, rank: 2 },
      { name: 'Avery', guesses: 1, elapsedSeconds: 4, rank: 3 },
      { name: 'Kai', guesses: 1, elapsedSeconds: null, rank: 4 },
      { name: 'Casey', guesses: 2, elapsedSeconds: 2, rank: 5 },
    ],
  })));
  render(<Game request={request} />);
  const board = within(await screen.findByRole('region', { name: 'Today’s leaderboard' }));
  const toggle = board.getByRole('checkbox', { name: /Remove possible cheaters/ });
  expect(toggle).not.toBeChecked();
  expect(board.getAllByText('Flagged').map(badge => badge.closest('li')?.getAttribute('value'))).toEqual(['1', '2']);

  fireEvent.click(toggle);
  expect(board.queryByText('Sam')).not.toBeInTheDocument();
  expect(board.getAllByRole('listitem').map(row => row.getAttribute('value'))).toEqual(['3', '4', '5']);

  fireEvent.click(toggle);
  expect(board.getByText('Sam')).toBeVisible();
  expect(request).toHaveBeenCalledTimes(1);
});
