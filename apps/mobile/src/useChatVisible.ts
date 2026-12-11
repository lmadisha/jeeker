import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

export function useChatVisible() {
  const [visible, setVisible] = useState(false);
  useFocusEffect(useCallback(() => {
    setVisible(AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', (state) => setVisible(state === 'active'));
    return () => {
      subscription.remove();
      setVisible(false);
    };
  }, []));
  return visible;
}
