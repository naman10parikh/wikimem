import { describe, it, expect } from 'vitest';
import { parse } from 'yaml';
import { getDefaultConfig } from '../src/templates/config-yaml.js';

describe('getDefaultConfig', () => {
  it.each(['personal', 'legal: contracts', '#ml', 'the "big" one'])('writes valid YAML for the template name %s', (template) => {
    const config = parse(getDefaultConfig(template)) as { vault: { name: string; template: string } };
    expect(config.vault.template).toBe(template);
    expect(config.vault.name).toBe(`My ${template.charAt(0).toUpperCase()}${template.slice(1)} Wiki`);
  });
});
