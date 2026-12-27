import type { JobInput } from '@jeeker/shared';
import * as Location from 'expo-location';

const toPoint = ({ coords }: Location.LocationObject) => ({ lat: coords.latitude, lng: coords.longitude });

// Two forms save this place, so an older position must not pass for the current one.
const LAST_KNOWN_MAX_AGE_MS = 10 * 60 * 1000;

// Set when the normal request fails, so that Google's Location Accuracy dialog does not come back on every page.
let skipDialog = false;

/** `denied`: no permission. `unavailable`: allowed, but the phone has no location. Never rejects. */
export async function getDeviceLocation(): Promise<JobInput['location'] | 'denied' | 'unavailable'> {
  try {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (!granted) return 'denied';
    if (!skipDialog) {
      try {
        return toPoint(await Location.getCurrentPositionAsync({}));
      } catch {
        skipDialog = true;
      }
    }
    // High accuracy may use GPS, which still works when someone declines Google's setting.
    const known = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false })
      .catch(() => Location.getLastKnownPositionAsync({ maxAge: LAST_KNOWN_MAX_AGE_MS }));
    if (known) return toPoint(known);
  } catch { /* No location, as below. */ }
  skipDialog = false; // The dialog is the quickest way to turn the setting on, so "Try again" may show it.
  return 'unavailable';
}
