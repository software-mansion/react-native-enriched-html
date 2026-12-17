import { TestScreen } from './TestScreen';

interface ScrollOffsetTestScreenProps {
  onSwitch: () => void;
  onSwitchEnrichedText: () => void;
}

// The test screen with the editor's scroll offset shown below it, for e2e
// tests of onScroll. Maestro turns this on with a launch argument
// (showScrollOffset); Argent cannot pass launch arguments on Android, so its
// tests open this screen from the start screen instead.
export function ScrollOffsetTestScreen(props: ScrollOffsetTestScreenProps) {
  return <TestScreen showScrollOffset {...props} />;
}
