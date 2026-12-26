import { en } from '@jeeker/i18n';
import { useRouter } from 'expo-router';

import { Button } from '../signin/ui';

/** The way back from a page on top of the tabs: where it was opened from, else `/`. */
export function useBack() {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace('/'));
}

export function Back() {
  return <Button quiet label={en.push.back} onPress={useBack()} />;
}
