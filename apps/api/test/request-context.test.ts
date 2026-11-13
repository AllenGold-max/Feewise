import { describe, expect, it } from 'vitest';
import { currentContext, requireSchoolId, runWithContext } from '../src/core/request-context';

const base = { requestId: 'req-1', userId: null, role: null, schoolId: null, platformRole: null };

describe('request context', () => {
  it('is empty outside a request', () => {
    expect(currentContext()).toBeUndefined();
    expect(() => requireSchoolId()).toThrow();
  });

  it('is visible to code awaited inside the request, and isolated between requests', async () => {
    const seen: Array<string | null> = [];
    await Promise.all(
      ['school-a', 'school-b'].map((schoolId) =>
        runWithContext({ ...base, schoolId }, async () => {
          await new Promise((resolve) => setTimeout(resolve, schoolId === 'school-a' ? 20 : 0));
          seen.push(requireSchoolId());
        }),
      ),
    );
    expect(seen.sort()).toEqual(['school-a', 'school-b']);
  });

  it('refuses requireSchoolId() when the request has no school', async () => {
    await runWithContext(base, async () => {
      expect(() => requireSchoolId()).toThrow();
    });
  });
});
