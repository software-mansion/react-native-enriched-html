import { useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, Text } from 'react-native';
import { EnrichedTextInput } from 'react-native-enriched-html';
import { Button } from '../components/Button';
import { Toolbar } from '../components/Toolbar';
import { LinkModal } from '../components/LinkModal';
import { MentionPopup } from '../components/MentionPopup';
import { ImageModal } from '../components/ImageModal';
import { ValueModal } from '../components/ValueModal';
import { HtmlSection } from '../components/HtmlSection';
import { useEditorState } from '../hooks/useEditorState';
import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import { LINK_REGEX, htmlStyle } from '../constants/editorConfig';
import { withTranslucentBackgrounds } from '../utils/withTranslucentBackgrounds';

interface TestScreenProps {
  showScrollOffset: boolean;
  onSwitch: () => void;
  onSwitchEnrichedText: () => void;
}

export function TestScreen({
  showScrollOffset,
  onSwitch,
  onSwitchEnrichedText,
}: TestScreenProps) {
  const editor = useEditorState();
  const [sizeMode, setSizeMode] = useState<'base' | 'max'>('base');
  const [isTranslucent, setIsTranslucent] = useState(false);
  // The displayed offset is committed to state only once scrolling settles,
  // so the screen doesn't re-render on every scroll event.
  const [scrollOffset, setScrollOffset] = useState(0);
  const scrollSettleTimeout = useRef<ReturnType<typeof setTimeout>>(undefined);
  const keyboardHeight = useKeyboardHeight();

  const editorHtmlStyle = useMemo(
    () => (isTranslucent ? withTranslucentBackgrounds(htmlStyle) : htmlStyle),
    [isTranslucent]
  );

  useEffect(() => () => clearTimeout(scrollSettleTimeout.current), []);

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scrollContainer}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: styles.scrollContent.padding + keyboardHeight },
        ]}
        testID="full-screen"
      >
        <View style={styles.buttonStack}>
          <Button
            title="Focus"
            onPress={editor.handleFocus}
            style={styles.button}
            testID="focus-button"
          />
          <Button
            title="Blur"
            onPress={editor.handleBlur}
            style={styles.button}
            testID="blur-button"
          />
          <Button
            title="Clear"
            onPress={editor.handleClear}
            style={styles.button}
            testID="clear-button"
          />
          <Button
            title={sizeMode === 'max' ? 'Base' : 'Max'}
            onPress={() => setSizeMode(sizeMode === 'max' ? 'base' : 'max')}
            style={styles.button}
            testID="size-max-button"
          />
        </View>
        <View style={styles.editor} testID="editor-container">
          <EnrichedTextInput
            ref={editor.ref}
            mentionIndicators={['@', '#']}
            style={
              sizeMode === 'max'
                ? { ...styles.editorInput, ...styles.editorInputMax }
                : styles.editorInput
            }
            htmlStyle={editorHtmlStyle}
            placeholder="Type something here..."
            placeholderTextColor="rgb(0, 26, 114)"
            selectionColor="deepskyblue"
            cursorColor="dodgerblue"
            autoCapitalize="sentences"
            linkRegex={LINK_REGEX}
            onChangeText={(e) => editor.handleChangeText(e.nativeEvent)}
            onChangeHtml={(e) => editor.handleChangeHtml(e.nativeEvent)}
            onChangeState={(e) => editor.handleChangeState(e.nativeEvent)}
            onLinkDetected={editor.handleLinkDetected}
            onMentionDetected={console.log}
            onStartMention={editor.handleStartMention}
            onChangeMention={editor.handleChangeMention}
            onEndMention={editor.handleEndMention}
            onFocus={editor.handleFocusEvent}
            onBlur={editor.handleBlurEvent}
            onScroll={(e) => {
              editor.handleScroll(e.nativeEvent);
              if (showScrollOffset) {
                const offsetY = e.nativeEvent.contentOffset.y;
                clearTimeout(scrollSettleTimeout.current);
                scrollSettleTimeout.current = setTimeout(
                  () => setScrollOffset(offsetY),
                  100
                );
              }
            }}
            onChangeSelection={(e) =>
              editor.handleSelectionChangeEvent(e.nativeEvent)
            }
            onKeyPress={(e) => editor.handleKeyPress(e.nativeEvent)}
            onSubmitEditing={(e) =>
              editor.handleSubmitEditingEvent(e.nativeEvent)
            }
            onPasteImages={(e) => editor.handlePasteImagesEvent(e.nativeEvent)}
            testID="editor-input"
          />
          <Toolbar
            stylesState={editor.stylesState}
            editorRef={editor.ref}
            onOpenLinkModal={editor.openLinkModal}
            onSelectImage={editor.openImageModal}
            layout="grid"
          />
          {showScrollOffset && (
            <Text
              testID="scroll-offset-output"
              style={styles.scrollOffsetOutput}
            >
              Scroll offset: {scrollOffset.toFixed(2)}
            </Text>
          )}
        </View>
        <HtmlSection currentHtml={editor.currentHtml} />
        <View style={styles.buttonRow}>
          <Button
            title="Set Value"
            onPress={editor.openValueModal}
            style={styles.rowButton}
            testID="set-value-button"
          />
          <Button
            title={isTranslucent ? 'Opaque' : 'Translucent'}
            onPress={() => setIsTranslucent(!isTranslucent)}
            style={styles.rowButton}
            testID="toggle-translucent-button"
          />
        </View>
        <View style={styles.buttonRow}>
          <Button
            title="Dev Screen"
            onPress={onSwitch}
            style={styles.rowButton}
            testID="toggle-screen-button"
          />
          <Button
            title="Enriched Text Screen"
            onPress={onSwitchEnrichedText}
            style={styles.rowButton}
            testID="toggle-enriched-text-screen-button"
          />
        </View>
      </ScrollView>
      <LinkModal
        avoidKeyboard
        isOpen={editor.isLinkModalOpen}
        editedText={
          editor.insideCurrentLink
            ? editor.currentLink.text
            : (editor.selection?.text ?? '')
        }
        editedUrl={editor.insideCurrentLink ? editor.currentLink.url : ''}
        onSubmit={editor.submitLink}
        onClose={editor.closeLinkModal}
      />
      <ImageModal
        avoidKeyboard
        isOpen={editor.isImageModalOpen}
        onSubmit={editor.selectImage}
        onClose={editor.closeImageModal}
      />
      <ValueModal
        avoidKeyboard
        isOpen={editor.isValueModalOpen}
        onSubmit={editor.submitSetValue}
        onClose={editor.closeValueModal}
      />
      <MentionPopup
        variant="user"
        data={editor.userMention.data}
        isOpen={editor.isUserPopupOpen}
        onItemPress={editor.handleUserMentionSelected}
      />
      <MentionPopup
        variant="channel"
        data={editor.channelMention.data}
        isOpen={editor.isChannelPopupOpen}
        onItemPress={editor.handleChannelMentionSelected}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'white',
    paddingTop: 100,
  },
  scrollContainer: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    padding: 16,
    alignItems: 'center',
  },
  editor: {
    width: '100%',
  },
  buttonStack: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    gap: 8,
  },
  button: {
    flex: 1,
  },
  buttonRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 8,
  },
  rowButton: {
    flex: 1,
  },
  editorInput: {
    marginTop: 24,
    width: '100%',
    maxHeight: 180,
    backgroundColor: 'gainsboro',
    fontSize: 18,
    fontFamily: 'Nunito-Regular',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  editorInputMax: {
    maxHeight: 400,
  },
  scrollOffsetOutput: {
    width: '100%',
    backgroundColor: 'gainsboro',
    padding: 8,
    color: 'rgb(0, 26, 114)',
    fontFamily: 'Nunito-Regular',
    fontSize: 16,
    textAlign: 'center',
  },
});
