import type { JobInput } from '@jeeker/shared';
import * as Location from 'expo-location';

export async function getDeviceLocation(): Promise<JobInput['location'] | null> {
  try {
    const { granted } = await Location.requestForegroundPermissionsAsync();
    if (!granted) return null;
    const { coords } = await Location.getCurrentPositionAsync({});
    return { lat: coords.latitude, lng: coords.longitude };
  } catch {
    return null;
  }
}
