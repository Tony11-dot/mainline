import { useState } from 'react';
import { signOutOtherDevices } from '../../lib/auth';
import { t, tn } from '../../lib/i18n';
import { Button } from '../../ui/primitives';
import { FormRow } from '../../ui/kit';

/** "Sign out other devices": ends every other session of the account and says how many there were. */
export function SignOutOthers() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; failed?: boolean } | null>(null);
  const run = async () => {
    setBusy(true);
    try {
      const n = await signOutOtherDevices();
      setResult({ text: n > 0 ? tn(n, 'Signed out {n} other device', 'Signed out {n} other devices') : t('No other devices were signed in') });
    } catch (e) {
      setResult({ text: (e as Error).message, failed: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <FormRow
      label={t('Sign out other devices')}
      hint={
        <>
          {t('Ends your sign-in on every other device. This one stays signed in.')}
          <span role="status" className={`block ${result?.failed ? 'text-bad-ink' : 'text-ink'}`}>
            {result?.text}
          </span>
        </>
      }
      stack
    >
      <Button size="sm" disabled={busy} onClick={() => void run()}>
        {t('Sign out other devices')}
      </Button>
    </FormRow>
  );
}
