import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_CONSOLE_ENTRIES, useConsoleStore } from './consoleStore';

beforeEach(() => useConsoleStore.getState().clear());

describe('consoleStore', () => {
  it('keeps entries in order with the level, the text and an increasing id', () => {
    const { add } = useConsoleStore.getState();
    add('log', 'one');
    add('error', 'two');
    const { entries } = useConsoleStore.getState();
    expect(entries.map((e) => [e.level, e.text])).toEqual([['log', 'one'], ['error', 'two']]);
    expect(entries[1].id).toBeGreaterThan(entries[0].id);
    expect(entries[0].timestamp).toBeGreaterThan(0);
  });

  it('never reuses an id, not even after clear', () => {
    useConsoleStore.getState().add('log', 'a');
    const first = useConsoleStore.getState().entries[0].id;
    useConsoleStore.getState().clear();
    expect(useConsoleStore.getState().entries).toEqual([]);
    useConsoleStore.getState().add('log', 'b');
    expect(useConsoleStore.getState().entries[0].id).toBeGreaterThan(first);
  });

  it('keeps only the newest MAX_CONSOLE_ENTRIES lines', () => {
    expect(MAX_CONSOLE_ENTRIES).toBe(200);
    for (let i = 0; i < MAX_CONSOLE_ENTRIES + 5; i += 1) useConsoleStore.getState().add('log', `line ${i}`);
    const { entries } = useConsoleStore.getState();
    expect(entries).toHaveLength(MAX_CONSOLE_ENTRIES);
    expect(entries[0].text).toBe('line 5');
    expect(entries[entries.length - 1].text).toBe(`line ${MAX_CONSOLE_ENTRIES + 4}`);
  });

  it('exactly MAX_CONSOLE_ENTRIES lines are all kept', () => {
    for (let i = 0; i < MAX_CONSOLE_ENTRIES; i += 1) useConsoleStore.getState().add('log', `line ${i}`);
    expect(useConsoleStore.getState().entries[0].text).toBe('line 0');
  });
});
