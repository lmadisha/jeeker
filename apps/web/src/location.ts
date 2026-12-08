import type { JobInput } from '@jeeker/shared';

export function getDeviceLocation(done: (location: JobInput['location'] | null) => void) {
  const geolocation = navigator.geolocation;
  if (!geolocation) return done(null);
  geolocation.getCurrentPosition(
    ({ coords }) => done({ lat: coords.latitude, lng: coords.longitude }),
    () => done(null),
    { enableHighAccuracy: false, timeout: 15000 },
  );
}
