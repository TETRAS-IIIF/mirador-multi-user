import { useEffect, useState } from 'react';
import {
  type AssistantModel,
  getModels,
  PROVIDER_KEYS_CHANGED,
} from './api.ts';
import { initialModel, saveModel } from './modelChoice.ts';

/** Models the user may pick, and their last choice when still allowed. */
export function useAssistantModels() {
  const [models, setModels] = useState<AssistantModel[]>([]);
  const [model, setModel] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      getModels()
        .then((list) => {
          // An unexpected answer (older or misconfigured assistant) must not break the panel.
          if (cancelled || !list || !Array.isArray(list.models)) return;
          setModels(list.models);
          // Loaded again after a key change: keep the model in use if it is still there.
          setModel((current) =>
            current && list.models.some((m) => m.id === current)
              ? current
              : initialModel(list),
          );
        })
        .catch(() => undefined);
    void load();
    window.addEventListener(PROVIDER_KEYS_CHANGED, load);
    return () => {
      cancelled = true;
      window.removeEventListener(PROVIDER_KEYS_CHANGED, load);
    };
  }, []);

  const chooseModel = (id: string) => {
    setModel(id);
    saveModel(id);
  };

  return { models, model, chooseModel };
}
