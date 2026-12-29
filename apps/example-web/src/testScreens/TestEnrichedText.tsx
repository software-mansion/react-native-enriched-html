import { useMemo, useState, type ChangeEvent } from 'react';
import {
  EnrichedText,
  type OnImagePressEvent,
  type OnLinkPressEvent,
  type OnMentionPressEvent,
} from 'react-native-enriched-html';
import type { TextStyle } from 'react-native';
import { WEB_DEFAULT_HTML_STYLE } from '../defaultHtmlStyle';
import { overrideHtmlStyle } from '../utils/overrideHtmlStyle';

const INITIAL_VALUE = '<html><p></p></html>';

export function TestEnrichedText() {
  const [htmlInput, setHtmlInput] = useState(INITIAL_VALUE);
  const [value, setValue] = useState(INITIAL_VALUE);
  const [lastImagePress, setLastImagePress] =
    useState<OnImagePressEvent | null>(null);
  const [lastLinkPress, setLastLinkPress] = useState<OnLinkPressEvent | null>(
    null
  );
  const [lastMentionPress, setLastMentionPress] =
    useState<OnMentionPressEvent | null>(null);
  const [isWide, setIsWide] = useState(false);
  const [htmlStyleOverrideJson, setHtmlStyleOverrideJson] = useState('');

  const htmlStyle = useMemo(
    () => overrideHtmlStyle(WEB_DEFAULT_HTML_STYLE, htmlStyleOverrideJson),
    [htmlStyleOverrideJson]
  );

  return (
    <div data-testid="test-enriched-text-root">
      <div
        data-testid="test-enriched-text-display"
        style={enrichedTextContainerStyle}
      >
        <EnrichedText
          style={isWide ? enrichedTextWideStyle : enrichedTextStyle}
          htmlStyle={htmlStyle}
          onLinkPress={setLastLinkPress}
          onMentionPress={setLastMentionPress}
          onImagePress={setLastImagePress}
        >
          {value}
        </EnrichedText>
      </div>

      <button
        type="button"
        data-testid="test-enriched-text-toggle-width-button"
        onClick={() => {
          setIsWide((prev) => !prev);
        }}
      >
        Toggle width
      </button>

      <textarea
        data-testid="test-enriched-text-html-style-override"
        value={htmlStyleOverrideJson}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => {
          setHtmlStyleOverrideJson(e.target.value);
        }}
        placeholder={'htmlStyle override, e.g. { "h1": { "bold": false } }'}
        rows={3}
      />
      <textarea
        data-testid="test-enriched-text-html-input"
        value={htmlInput}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => {
          setHtmlInput(e.target.value);
        }}
        rows={4}
      />
      <button
        type="button"
        data-testid="test-enriched-text-set-value-button"
        onClick={() => {
          setValue(htmlInput);
        }}
      >
        Set value
      </button>

      <pre data-testid="test-enriched-text-value-output">{value}</pre>

      <pre data-testid="test-enriched-text-image-press-output">
        {JSON.stringify(lastImagePress)}
      </pre>
      <pre data-testid="test-enriched-text-link-press-output">
        {JSON.stringify(lastLinkPress)}
      </pre>
      <pre data-testid="test-enriched-text-mention-press-output">
        {JSON.stringify(lastMentionPress)}
      </pre>
    </div>
  );
}

const enrichedTextStyle: TextStyle = {
  width: '100%',
  maxWidth: 360,
  paddingVertical: 8,
  paddingHorizontal: 8,
  backgroundColor: 'gainsboro',
  fontSize: 16,
};

const enrichedTextWideStyle: TextStyle = {
  ...enrichedTextStyle,
  minWidth: 360,
  maxWidth: 720,
};

const enrichedTextContainerStyle = {
  width: 'fit-content',
};
