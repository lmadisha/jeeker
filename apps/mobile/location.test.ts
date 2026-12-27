import * as Location from 'expo-location';
import { beforeEach, expect, test, vi } from 'vitest';

vi.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  requestForegroundPermissionsAsync: vi.fn(),
  getCurrentPositionAsync: vi.fn(),
  getLastKnownPositionAsync: vi.fn(),
}));

const permission = vi.mocked(Location.requestForegroundPermissionsAsync);
const current = vi.mocked(Location.getCurrentPositionAsync);
const lastKnown = vi.mocked(Location.getLastKnownPositionAsync);
const position = {
  coords: { latitude: -26, longitude: 28, altitude: null, accuracy: null, altitudeAccuracy: null, heading: null, speed: null },
  timestamp: 0,
};
const point = { lat: -26, lng: 28 };
const withoutDialog = { accuracy: Location.Accuracy.High, mayShowUserSettingsDialog: false };

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  permission.mockResolvedValue({ granted: true } as Location.LocationPermissionResponse);
  current.mockRejectedValue(new Error('No position'));
  lastKnown.mockResolvedValue(null);
});

test('returns denied when permission is refused', async () => {
  permission.mockResolvedValue({ granted: false } as Location.LocationPermissionResponse);
  const { getDeviceLocation } = await import('./src/location');

  await expect(getDeviceLocation()).resolves.toBe('denied');
  expect(current).not.toHaveBeenCalled();
  expect(lastKnown).not.toHaveBeenCalled();
});

test('uses the normal location first', async () => {
  current.mockResolvedValueOnce(position);
  const { getDeviceLocation } = await import('./src/location');

  await expect(getDeviceLocation()).resolves.toEqual(point);
  expect(current.mock.calls).toEqual([[{}]]);
  expect(lastKnown).not.toHaveBeenCalled();
});

test('requests high accuracy without the dialog after a decline', async () => {
  current.mockRejectedValueOnce(new Error('Dialog declined')).mockResolvedValueOnce(position);
  const { getDeviceLocation } = await import('./src/location');

  await expect(getDeviceLocation()).resolves.toEqual(point);
  expect(current.mock.calls).toEqual([[{}], [withoutDialog]]);
  expect(lastKnown).not.toHaveBeenCalled();
});

test('uses the last known location, at most 10 minutes old, if the request without the dialog also fails', async () => {
  lastKnown.mockResolvedValueOnce(position);
  const { getDeviceLocation } = await import('./src/location');

  await expect(getDeviceLocation()).resolves.toEqual(point);
  expect(current.mock.calls).toEqual([[{}], [withoutDialog]]);
  expect(lastKnown.mock.calls).toEqual([[{ maxAge: 600_000 }]]);
});

test('returns unavailable when there is no current or last known location', async () => {
  const { getDeviceLocation } = await import('./src/location');

  await expect(getDeviceLocation()).resolves.toBe('unavailable');
  expect(current.mock.calls).toEqual([[{}], [withoutDialog]]);
  expect(lastKnown).toHaveBeenCalledOnce();
});

test('skips the dialog on the next call after finding a fallback location', async () => {
  current.mockRejectedValueOnce(new Error('Dialog declined')).mockResolvedValue(position);
  const { getDeviceLocation } = await import('./src/location');

  await expect(getDeviceLocation()).resolves.toEqual(point);
  await expect(getDeviceLocation()).resolves.toEqual(point);
  expect(current.mock.calls).toEqual([[{}], [withoutDialog], [withoutDialog]]);
});

test.each(['no last known position', 'last known request fails'])(
  'tries the normal request again after %s',
  async (outcome) => {
    if (outcome === 'last known request fails') lastKnown.mockRejectedValueOnce(new Error('No position'));
    const { getDeviceLocation } = await import('./src/location');

    await expect(getDeviceLocation()).resolves.toBe('unavailable');
    current.mockResolvedValueOnce(position);
    await expect(getDeviceLocation()).resolves.toEqual(point);
    expect(current.mock.calls).toEqual([[{}], [withoutDialog], [{}]]);
  },
);

test('resolves when the permission request itself fails', async () => {
  permission.mockRejectedValueOnce(new Error('Permission request failed'));
  const { getDeviceLocation } = await import('./src/location');

  await expect(getDeviceLocation()).resolves.toBe('unavailable');
  expect(current).not.toHaveBeenCalled();
});
