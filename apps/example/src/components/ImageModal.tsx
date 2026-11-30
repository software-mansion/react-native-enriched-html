import { type FC, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Button } from './Button';
import { Icon } from './Icon';
import { ModalShell } from './ModalShell';

interface ImageModalProps {
  isOpen: boolean;
  avoidKeyboard?: boolean;
  onClose: () => void;
  onSubmit: (
    width: number | undefined,
    height: number | undefined,
    url?: string
  ) => void;
}

export const ImageModal: FC<ImageModalProps> = ({
  isOpen,
  avoidKeyboard,
  onClose,
  onSubmit,
}) => {
  const [width, setWidth] = useState('');
  const [height, setHeight] = useState('');
  const [url, setUrl] = useState('');
  const pendingSubmit = useRef<(() => void) | null>(null);

  const handleSave = () => {
    const parsedWidth = parseFloat(width);
    const parsedHeight = parseFloat(height);
    const finalWidth = isNaN(parsedWidth) ? undefined : parsedWidth;
    const finalHeight = isNaN(parsedHeight) ? undefined : parsedHeight;
    const submit = () =>
      onSubmit(finalWidth, finalHeight, url.trim() === '' ? undefined : url);

    // On iOS, onSubmit may present the photo picker, which fails silently
    // while this modal is still being dismissed. Submit once it's gone.
    if (Platform.OS === 'ios') {
      pendingSubmit.current = submit;
    } else {
      submit();
    }
    onClose();
    resetState();
  };

  const handleDismiss = () => {
    pendingSubmit.current?.();
    pendingSubmit.current = null;
  };

  const closeModal = () => {
    onClose();
    resetState();
  };

  const resetState = () => {
    setWidth('');
    setHeight('');
    setUrl('');
  };

  return (
    <ModalShell
      isOpen={isOpen}
      avoidKeyboard={avoidKeyboard}
      onDismiss={handleDismiss}
    >
      <View style={styles.modal}>
        <View style={styles.header}>
          <Pressable
            testID="image-modal-close-button"
            onPress={closeModal}
            style={styles.closeButton}
          >
            <Icon name="close" color="rgb(0, 26, 114)" size={20} />
          </Pressable>
        </View>
        <View style={styles.content}>
          <TextInput
            testID="image-modal-width-input"
            placeholder="Width"
            style={styles.input}
            value={width}
            onChangeText={setWidth}
          />
          <TextInput
            testID="image-modal-height-input"
            placeholder="Height"
            style={styles.input}
            value={height}
            onChangeText={setHeight}
          />
          <TextInput
            testID="image-modal-url-input"
            placeholder="Remote URL"
            style={styles.input}
            value={url}
            autoCapitalize="none"
            onChangeText={setUrl}
            autoCorrect={false}
          />
          <Button
            testID="image-modal-submit-button"
            title="Choose Image"
            onPress={handleSave}
            style={styles.saveButton}
          />
        </View>
      </View>
    </ModalShell>
  );
};

const styles = StyleSheet.create({
  modal: {
    width: 300,
    height: 320,
    backgroundColor: 'white',
    borderRadius: 8,
    padding: 16,
  },
  header: {
    width: '100%',
    alignItems: 'flex-end',
  },
  closeButton: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 24,
    height: 24,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  input: {
    fontSize: 15,
    borderBottomWidth: 1,
    borderBottomColor: 'grey',
    width: '100%',
    marginVertical: 10,
  },
  saveButton: {
    width: '75%',
  },
});
