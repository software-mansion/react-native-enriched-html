import { useState } from 'react';
import { DevScreen } from './screens/DevScreen';
import { TestScreen } from './screens/TestScreen';
import { EnrichedTextScreen } from './screens/EnrichedTextScreen';

type Screen = 'dev' | 'test' | 'testScrollOffset' | 'enrichedText';

interface AppProps {
  // Set by the e2e tests at launch, see MainActivity and SceneDelegate
  initialScreen?: Screen;
  showScrollOffset?: boolean;
}

export default function App({
  initialScreen = 'dev',
  showScrollOffset = false,
}: AppProps) {
  const [screen, setScreen] = useState<Screen>(initialScreen);

  if (screen === 'test' || screen === 'testScrollOffset') {
    return (
      <TestScreen
        showScrollOffset={showScrollOffset || screen === 'testScrollOffset'}
        onSwitch={() => setScreen('dev')}
        onSwitchEnrichedText={() => setScreen('enrichedText')}
      />
    );
  }

  if (screen === 'enrichedText') {
    return <EnrichedTextScreen onSwitch={() => setScreen('test')} />;
  }

  return <DevScreen onSwitch={() => setScreen('test')} />;
}
