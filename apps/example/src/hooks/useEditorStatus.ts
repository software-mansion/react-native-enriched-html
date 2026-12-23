import { useRef, useState } from 'react';

const MAX_LENGTH = 40;

/**
 * Describes what the editor has reported so far, for the e2e tests: they wait
 * for it after typing or tapping, because the editor gets the input a moment
 * later. Example: `focused, values set: 1, caret after "Hello⏎World"`.
 */
export function useEditorStatus() {
  const [isFocused, setIsFocused] = useState(false);
  const [text, setText] = useState('');
  const [caret, setCaret] = useState(0);
  const [valuesSet, setValuesSet] = useState(0);
  const isSettingValue = useRef(false);

  const beforeCaret = text
    .slice(0, caret)
    .replace(/\u200B/g, '')
    .replace(/\n/g, '⏎')
    .slice(-MAX_LENGTH);

  return {
    status: `${isFocused ? 'focused' : 'blurred'}, values set: ${valuesSet}, caret after "${beforeCaret}"`,
    onFocusChange: setIsFocused,
    onTextChange: setText,
    onCaretChange: setCaret,
    onSetValue: () => {
      isSettingValue.current = true;
    },
    onHtmlChange: () => {
      if (!isSettingValue.current) return;
      isSettingValue.current = false;
      setValuesSet((count) => count + 1);
    },
  };
}
