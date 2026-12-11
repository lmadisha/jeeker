'use client';

import { useEffect, useState } from 'react';

export function useChatVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    // Visible is enough: a window beside another one has no focus but its chat is still on screen.
    const update = () => setVisible(document.visibilityState === 'visible');
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}
