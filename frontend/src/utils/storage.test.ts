import { beforeEach, describe, expect, it, vi } from 'vitest';
import storage, { onTokenChange } from './storage.ts';

// Some test environments (CI) have no localStorage: use an in-memory one.
const memoryStorage = (() => {
  let items: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in items ? items[key] : null),
    setItem: (key: string, value: string) => {
      items[key] = String(value);
    },
    removeItem: (key: string) => {
      delete items[key];
    },
    clear: () => {
      items = {};
    },
  };
})();

describe('storage token changes', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage,
      configurable: true,
    });
    window.localStorage.clear();
  });

  it('notifies listeners when the token is set or cleared', () => {
    const listener = vi.fn();
    const unsubscribe = onTokenChange(listener);

    storage.setToken('tok-1');
    expect(listener).toHaveBeenLastCalledWith('tok-1');

    storage.clearToken();
    expect(listener).toHaveBeenLastCalledWith(null);

    unsubscribe();
    storage.setToken('tok-2');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('notifies when another tab changes the token', () => {
    const listener = vi.fn();
    onTokenChange(listener);
    storage.setToken('tok-1');
    listener.mockClear();

    const event = Object.assign(new Event('storage'), {
      key: 'Mirador-multi-user-token',
    });
    window.dispatchEvent(event);
    expect(listener).toHaveBeenCalledWith('tok-1');

    // An unrelated key does not notify.
    listener.mockClear();
    const other = Object.assign(new Event('storage'), {
      key: 'Mirador-multi-user-user_mail',
    });
    window.dispatchEvent(other);
    expect(listener).not.toHaveBeenCalled();
  });
});
