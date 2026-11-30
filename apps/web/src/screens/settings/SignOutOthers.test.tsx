// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const signOutOtherDevices = vi.hoisted(() => vi.fn());
vi.mock('../../lib/auth', () => ({ signOutOtherDevices }));
import { SignOutOthers } from './SignOutOthers';

afterEach(() => {
  cleanup();
  signOutOtherDevices.mockReset();
});

const press = () => fireEvent.click(screen.getByRole('button', { name: 'Sign out other devices' }));

describe('SignOutOthers', () => {
  it('disables the button while it works, then says how many devices were signed out', async () => {
    let done!: (n: number) => void;
    signOutOtherDevices.mockReturnValue(new Promise<number>((r) => (done = r)));
    render(<SignOutOthers />);
    press();
    expect(screen.getByRole('button', { name: 'Sign out other devices' })).toHaveProperty('disabled', true);
    done(2);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Signed out 2 other devices'));
    expect(screen.getByRole('button', { name: 'Sign out other devices' })).toHaveProperty('disabled', false);
  });

  it('uses the singular for one, and a plain message for none', async () => {
    signOutOtherDevices.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    render(<SignOutOthers />);
    press();
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Signed out 1 other device'));
    press();
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('No other devices were signed in'));
  });

  it('shows the error when the call fails', async () => {
    signOutOtherDevices.mockRejectedValue(new Error('Sign in first'));
    render(<SignOutOthers />);
    press();
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Sign in first'));
  });
});
