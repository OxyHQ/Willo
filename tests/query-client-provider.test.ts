import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// Willo's own React Query hooks (`useFrames`, `useCameraSnapshot`, `HomeProvider`'s
// `useQueryClient`) throw while rendering when no `QueryClientProvider` is above them, which
// unmounts the whole tree and leaves willo.sh blank. `OxyProvider` supplied one up to services 14
// and stopped in 15, so the app has to mount its own, above every component that uses it.
const FRONTEND = path.join(import.meta.dirname, '../packages/frontend');
const QUERY_HOOKS = /\buse(?:Query|QueryClient|Mutation|Queries|InfiniteQuery|IsFetching)\b/;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return ['node_modules', 'dist', '.expo'].includes(entry.name) ? [] : sources(file);
    }
    return /\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

test('the root layout mounts a QueryClientProvider above everything that uses React Query', () => {
  const consumers = sources(FRONTEND).filter((file) => {
    const source = readFileSync(file, 'utf8');
    return source.includes("'@tanstack/react-query'") && QUERY_HOOKS.test(source);
  });
  assert.ok(consumers.length > 0, 'expected the app to use React Query hooks');

  const layout = readFileSync(path.join(FRONTEND, 'app/_layout.tsx'), 'utf8');
  const provider = layout.indexOf('<QueryClientProvider');
  assert.ok(provider !== -1, 'app/_layout.tsx does not mount a QueryClientProvider');
  // `HomeProvider` is the first consumer in the tree; everything else sits inside it.
  assert.ok(
    provider < layout.indexOf('<HomeProvider>'),
    'QueryClientProvider must wrap HomeProvider, which calls useQueryClient',
  );
});
