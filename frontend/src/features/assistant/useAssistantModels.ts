import { useEffect, useState } from 'react';
import { type AssistantModel, getModels } from './api.ts';
import { initialModel, saveModel } from './modelChoice.ts';

/** Models the user may pick, and their last choice when still allowed. */
export function useAssistantModels() {
  const [models, setModels] = useState<AssistantModel[]>([]);
  const [model, setModel] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getModels()
      .then((list) => {
        // An unexpected answer (older or misconfigured assistant) must not break the panel.
        if (cancelled || !list || !Array.isArray(list.models)) return;
        setModels(list.models);
        setModel(initialModel(list));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const chooseModel = (id: string) => {
    setModel(id);
    saveModel(id);
  };

  return { models, model, chooseModel };
}
