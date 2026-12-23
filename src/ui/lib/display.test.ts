import { afterEach, describe, expect, it } from 'vitest';
import css from '../styles/index.css?raw';
import { applyTextSize, loadTextSize, saveTextSize, TEXT_SCALE, TEXT_SIZE_KEY } from './display';

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.textSize;
});

describe('text size', () => {
  it('is standard until chosen, and an unknown stored value reads as standard', () => {
    expect(loadTextSize()).toBe('standard');
    localStorage.setItem(TEXT_SIZE_KEY, 'huge');
    expect(loadTextSize()).toBe('standard');
  });

  it('saving keeps the choice and sets the root attribute; standard removes both', () => {
    saveTextSize('larger');
    expect(loadTextSize()).toBe('larger');
    expect(document.documentElement.dataset.textSize).toBe('larger');
    saveTextSize('standard');
    expect(localStorage.getItem(TEXT_SIZE_KEY)).toBeNull();
    expect(document.documentElement.dataset.textSize).toBeUndefined();
  });

  it('applies to the element given', () => {
    const el = document.createElement('div');
    applyTextSize('large', el);
    expect(el.dataset.textSize).toBe('large');
  });

  it('the CSS scales every text token by the same factors', () => {
    expect(css).toContain(`:root[data-text-size="large"] { --text-scale: ${TEXT_SCALE.large}; }`);
    expect(css).toContain(`:root[data-text-size="larger"] { --text-scale: ${TEXT_SCALE.larger}; }`);
    expect(css).not.toMatch(/--text-[a-z-]+: \d+px;/);
  });
});
