import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SavedServer } from './discovery/types';

const phone = vi.hoisted(() => ({
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
  getExpoPushTokenAsync: vi.fn(),
  registerPush: vi.fn(),
}));

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-device', () => ({ isDevice: true, deviceName: 'iPhone de Claire' }));
vi.mock('expo-constants', () => ({ default: { easConfig: { projectId: 'project' } } }));
vi.mock('expo-notifications', () => ({
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied' },
  setNotificationHandler: vi.fn(),
  addNotificationResponseReceivedListener: vi.fn(),
  getLastNotificationResponseAsync: () => Promise.resolve(null),
  getPermissionsAsync: phone.getPermissionsAsync,
  requestPermissionsAsync: phone.requestPermissionsAsync,
  getExpoPushTokenAsync: phone.getExpoPushTokenAsync,
}));
vi.mock('./api', () => ({ mobileApi: { registerPush: phone.registerPush } }));

import { pushProblem, registerPushNotifications, subscribePushProblem } from './notifications';

const server = { id: 'box' } as SavedServer;

beforeEach(() => {
  vi.resetAllMocks();
  phone.getPermissionsAsync.mockResolvedValue({ status: 'granted' });
  phone.getExpoPushTokenAsync.mockResolvedValue({ data: 'ExponentPushToken[test]' });
  phone.registerPush.mockResolvedValue(undefined);
});

describe('A phone that will not ring', () => {
  it('is reported when notifications are refused, then cleared once they are allowed', async () => {
    const changed = vi.fn();
    const unsubscribe = subscribePushProblem(changed);
    phone.getPermissionsAsync.mockResolvedValue({ status: 'denied' });
    phone.requestPermissionsAsync.mockResolvedValue({ status: 'denied' });

    await expect(registerPushNotifications(server, 'session')).resolves.toBe('permission-denied');
    expect(pushProblem()).toBe('permission-denied');

    phone.getPermissionsAsync.mockResolvedValue({ status: 'granted' });
    await expect(registerPushNotifications(server, 'session', { ask: false })).resolves.toBe(
      'registered',
    );
    expect(pushProblem()).toBeNull();
    expect(changed).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('is reported when the box could not register it', async () => {
    phone.registerPush.mockRejectedValue(new Error('offline'));
    await expect(registerPushNotifications(server, 'session')).rejects.toThrow('offline');
    expect(pushProblem()).toBe('failed');
  });

  it('does not ask the system question again when the app comes back', async () => {
    phone.getPermissionsAsync.mockResolvedValue({ status: 'denied' });
    await registerPushNotifications(server, 'session', { ask: false });
    expect(phone.requestPermissionsAsync).not.toHaveBeenCalled();
  });
});
