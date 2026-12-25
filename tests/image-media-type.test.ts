import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processImage } from '../src/processors/image.js';

const { create } = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create };
  },
}));

describe('processImage media type', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wikimem-image-test-'));
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-value');
    create.mockReset();
    create.mockResolvedValue({ content: [{ type: 'text', text: 'A chart' }] });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  const sentType = async (name: string, bytes: Buffer): Promise<string> => {
    const file = join(root, name);
    writeFileSync(file, bytes);
    await processImage(file);
    return create.mock.lastCall?.[0].messages[0].content[0].source.media_type;
  };

  it('sends the type of the bytes, not of the file name', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    const webp = Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 ', 'latin1');

    expect(await sentType('photo.jpg', png)).toBe('image/png');
    expect(await sentType('saved.jpg', webp)).toBe('image/webp');
  });

  it('falls back to the extension when the bytes are unknown', async () => {
    expect(await sentType('odd.png', Buffer.from('unknown'))).toBe('image/png');
  });
});
