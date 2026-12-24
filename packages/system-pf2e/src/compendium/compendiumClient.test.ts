import { reactive } from 'vue';
import { expect, it } from 'vitest';
import { createCompendiumRuntimeClient } from './compendiumClient.js';

it('sends the filters of a component to the worker as plain data', async () => {
  const sent: unknown[] = [];
  const worker = {
    onmessage: null as ((ev: { data: unknown }) => void) | null,
    // A real worker clones the message, and that fails for a reactive proxy
    postMessage(message: { id: number }) {
      sent.push(structuredClone(message));
      this.onmessage?.({ data: { id: message.id, ok: true, result: { entries: [] } } });
    },
    terminate: () => {},
  };
  const client = createCompendiumRuntimeClient({
    fetchImpl: () => Promise.reject(new Error('offline')),
    workerFactory: () => worker as unknown as Worker,
  });
  const filters = reactive({ rarities: ['rare'], categories: ['condition'] });
  await client.search({ rarities: filters.rarities, categories: filters.categories } as never);
  expect(sent).toMatchObject([
    { op: 'search', query: { rarities: ['rare'], categories: ['condition'] } },
  ]);
});
