// The model ids exist in the installed WebLLM's prebuilt list (the real package, nothing loaded).
import { prebuiltAppConfig } from '@mlc-ai/web-llm';
import { describe, expect, it } from 'vitest';
import { LOCAL_MODELS } from '../localModel';

describe('the on-device models', () => {
  it.each(Object.entries(LOCAL_MODELS))('%s (%s) is a prebuilt WebLLM model from Hugging Face', (_, id) => {
    const found = prebuiltAppConfig.model_list.find((m) => m.model_id === id);
    expect(found, id).toBeDefined();
    expect(found!.model).toBe(`https://huggingface.co/mlc-ai/${id}`);
    expect(found!.model_lib.startsWith('https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/')).toBe(true);
  });
});
