import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import WhatsNew from './WhatsNew';

beforeAll(() => { HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); }; });
beforeEach(() => localStorage.clear());

test('never reopens after being shown, even when the page closes before dismissal', () => {
  const view = render(<WhatsNew />);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(localStorage.getItem('tpstime-christmas-update-2026')).toBe('seen');
  view.unmount();
  render(<WhatsNew />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('announces the Christmas update and stays closed after dismissal', () => {
  const view = render(<WhatsNew />);
  const dialog = screen.getByRole('dialog', { name: /Happy holidays from TPSTime/ });
  expect(dialog).toHaveTextContent('Christmas mode brings gentle snowfall');
  expect(dialog).toHaveTextContent('Settings → Theme');
  fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  view.unmount();
  render(<WhatsNew />);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
