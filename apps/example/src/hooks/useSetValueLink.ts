import { useEffect, useRef } from 'react';
import { Keyboard, Linking, Platform } from 'react-native';

const SET_VALUE_LINK = 'enriched-example://set-value?';

/**
 * Lets the e2e tests set a screen's value in one step, instead of typing it
 * into the Set Value dialog: calls onValue with everything after
 * `enriched-example://set-value?`, e.g. `<p>Hello</p>`.
 */
export function useSetValueLink(onValue: (value: string) => void) {
  const latestOnValue = useRef(onValue);
  useEffect(() => {
    latestOnValue.current = onValue;
  });

  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) => {
      if (!url.startsWith(SET_VALUE_LINK)) return;
      Keyboard.dismiss();
      const value = url.slice(SET_VALUE_LINK.length);
      // iOS percent-encodes the characters a URL cannot have, Android does not
      // (so there a lone % in the value would make the decoding throw)
      latestOnValue.current(
        Platform.OS === 'ios' ? decodeURIComponent(value) : value
      );
    });
    return () => subscription.remove();
  }, []);
}
