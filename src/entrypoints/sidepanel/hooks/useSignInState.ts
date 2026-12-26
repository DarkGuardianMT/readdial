import { useEffect, useState } from 'react';
import { loadSignInState, watchSignInState, type SignInState } from '@/lib/providers/chatgpt-connect';

/** The ChatGPT sign-in in its tab: not running, running, or how it failed. */
export function useSignInState(): SignInState {
  const [state, setState] = useState<SignInState>('idle');
  useEffect(() => {
    let active = true;
    // A change that arrives while the first load is on its way is newer, and stays.
    let changed = false;
    const unwatch = watchSignInState((value) => {
      changed = true;
      setState(value);
    });
    void loadSignInState().then((value) => active && !changed && setState(value));
    return () => {
      active = false;
      unwatch();
    };
  }, []);
  return state;
}
