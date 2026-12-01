import { describe, it, expect } from 'vitest';
import { generateCurlCommand } from './utils';
import type { RequestLog } from '../../types';

// FE-09 (issue #49): cuplikan cURL wajib memakai requested_model
// (nama yang dikenali gateway), bukan UUID internal model_id, dan
// kutip tunggal di dalam prompt wajib lolos untuk shell.
describe('generateCurlCommand (FE-09, issue #49)', () => {
  const req = {
    id: 'req-1',
    model_id: '3f6b0f5e-0000-4000-8000-000000000001',
    requested_model: 'gpt-5',
  } as unknown as RequestLog;

  it('memakai requested_model, bukan UUID model_id', () => {
    const cmd = generateCurlCommand(req, null, 'https://gw.example');
    expect(cmd).toContain('"model": "gpt-5"');
    expect(cmd).not.toContain('3f6b0f5e-0000-4000-8000-000000000001');
  });

  it('meloloskan kutip tunggal prompt untuk shell', () => {
    const payload = {
      request_body: {
        messages: [{ role: 'user', content: "it's a test" }],
      },
    } as never;
    const cmd = generateCurlCommand(req, payload, 'https://gw.example');
    expect(cmd).toContain("it'\\''s a test");
  });
});
