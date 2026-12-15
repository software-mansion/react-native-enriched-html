import { type FC, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, StyleSheet } from 'react-native';

interface ModalShellProps {
  isOpen: boolean;
  avoidKeyboard?: boolean;
  // iOS only: called once the modal has finished dismissing.
  onDismiss?: () => void;
  children: ReactNode;
}

export const ModalShell: FC<ModalShellProps> = ({
  isOpen,
  avoidKeyboard = false,
  onDismiss,
  children,
}) => {
  return (
    <Modal
      visible={isOpen}
      animationType="slide"
      transparent
      onDismiss={onDismiss}
    >
      <KeyboardAvoidingView
        style={styles.container}
        behavior="padding"
        enabled={avoidKeyboard}
      >
        {children}
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
});
