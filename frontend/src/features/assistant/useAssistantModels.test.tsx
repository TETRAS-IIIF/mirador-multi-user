import { describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({
  getModels: vi.fn(),
  PROVIDER_KEYS_CHANGED: 'keys-changed',
}));
vi.mock('./api.ts', () => api);
const choice = vi.hoisted(() => ({
  initialModel: vi.fn(() => 'b'),
  saveModel: vi.fn(),
}));
vi.mock('./modelChoice.ts', () => choice);

import { useAssistantModels } from './useAssistantModels.ts';

describe('useAssistantModels', () => {
  it('loads the models, starts on the initial one, saves a new choice', async () => {
    const models = [
      { id: 'a', label: 'A', costTier: 1 },
      { id: 'b', label: 'B', costTier: 2 },
    ];
    api.getModels.mockResolvedValue({ models, default: 'a' });
    const { result } = renderHook(() => useAssistantModels());
    await waitFor(() => expect(result.current.model).toBe('b'));
    expect(result.current.models).toEqual(models);
    act(() => result.current.chooseModel('a'));
    expect(result.current.model).toBe('a');
    expect(choice.saveModel).toHaveBeenCalledWith('a');
  });

  it('ignores an unexpected answer', async () => {
    api.getModels.mockResolvedValue({});
    const { result } = renderHook(() => useAssistantModels());
    await act(async () => undefined);
    expect(result.current.models).toEqual([]);
    expect(result.current.model).toBeNull();
  });

  it('loads the models again when a key changes, keeping the one in use', async () => {
    const a = { id: 'a', label: 'A', costTier: 1 };
    const b = { id: 'b', label: 'B', costTier: 2 };
    api.getModels.mockResolvedValue({ default: 'b', models: [a, b] });
    const { result } = renderHook(() => useAssistantModels());
    await waitFor(() => expect(result.current.model).toBe('b'));
    act(() => result.current.chooseModel('a'));
    api.getModels.mockResolvedValue({ default: 'b', models: [a] });
    act(() => void window.dispatchEvent(new Event('keys-changed')));
    await waitFor(() => expect(result.current.models).toEqual([a]));
    expect(result.current.model).toBe('a');
  });
});
