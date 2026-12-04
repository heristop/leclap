import { describe, it, expect } from 'vitest';
import { fieldAdvisories } from '@/services/field-advisories';

// The field advisories read every reference as the fills do: a dotted one (`{{ intro.headline }}`) uses its field
// and is checked against the keys the field declares, and a repeat's item (`{{ item }}`) is no undeclared field.

type Bag = Record<string, unknown>;

const section = (extra: Bag): Bag => ({
  type: 'color_background',
  name: 's',
  options: { backgroundColor: '#000000', duration: 1 },
  ...extra,
});
const intro = { type: 'object', properties: { headline: { type: 'text', default: 'x' } }, default: { headline: 'x' } };
const rows = { type: 'list', items: { type: 'text' }, default: ['r1'] };

const codes = (template: Bag) => fieldAdvisories(template).map((finding) => finding.code);

describe('field advisories', () => {
  it('count a field used only through a dotted reference as used', () => {
    expect(codes({ global: { fields: { intro } }, sections: [section({ title: '{{ intro.headline }}' })] })).toEqual(
      []
    );
  });

  it('count a field read through a merged scope as used', () => {
    const template = {
      global: { fields: { ticket: { type: 'text', default: 'PR 1' } }, scopes: { evidence: { defaults: {} } } },
      sections: [section({ title: '{{ evidence.ticket }}' })],
    };

    expect(codes(template)).toEqual([]);
  });

  it('know the transition placeholders the engine fills in a raw fade', () => {
    const fade = {
      type: 'fade',
      values: { t: 'out', d: '{{ transitionDuration }}', st: '{{ transitionStartTime }}', color: '#000000' },
    };

    expect(
      codes({ global: { fields: { intro } }, sections: [section({ title: '{{ intro.headline }}', filters: [fade] })] })
    ).toEqual([]);
  });

  it('know the transition placeholders only as the engine spells them', () => {
    const fade = { type: 'fade', values: { t: 'out', d: '{{transitionDuration}}', color: '#000000' } };
    const findings = fieldAdvisories({
      global: { fields: { intro } },
      sections: [section({ title: '{{ intro.headline }} {{ introo }}', filters: [fade] })],
    });

    expect(findings.map((finding) => finding.path)).toEqual(['sections[0].title', 'sections[0].filters[0].values.d']);
    expect(JSON.stringify(findings)).not.toMatch(/transitionStartTime/);
  });

  it('know the item of a repeat (default scope name)', () => {
    expect(
      codes({ global: { fields: { rows } }, sections: [section({ repeat: { over: 'rows' }, title: '{{ item }}' })] })
    ).toEqual([]);
  });

  it('know the item of a repeat (its own scope name)', () => {
    expect(
      codes({
        global: { fields: { rows } },
        sections: [section({ repeat: { over: 'rows', as: 'row' }, title: '{{ row }}' })],
      })
    ).toEqual([]);
  });

  it('report a misspelt dotted key with the nearest declared one', () => {
    const findings = fieldAdvisories({
      global: { fields: { intro } },
      sections: [section({ title: '{{ intro.headline }} {{ intro.headlin }}' })],
    });

    expect(findings).toEqual([
      expect.objectContaining({ code: 'field_unknown_key', path: 'sections[0].title', suggestion: 'headline' }),
    ]);
  });

  it('still report a plain name nothing declares', () => {
    expect(
      codes({ global: { fields: { intro } }, sections: [section({ title: '{{ intro.headline }} {{ zz }}' })] })
    ).toEqual(['field_undefined']);
  });

  it('does not report field_unused for a field only a section $when reads', () => {
    const template = {
      global: { fields: { end_card: { type: 'enum', options: ['on', 'off'], default: 'on' } } },
      sections: [section({ $when: 'end_card=on' })],
    };

    expect(codes(template)).not.toContain('field_unused');
  });

  it('counts an element $when and a negated test as uses', () => {
    const template = {
      global: { fields: { subtitle: { type: 'text', default: '' } } },
      sections: [section({ filters: [{ type: 'text', $when: ['!subtitle'] }] })],
    };

    expect(codes(template)).not.toContain('field_unused');
  });

  it('still reports a field nothing reads', () => {
    const template = {
      global: { fields: { spare: { type: 'text', default: 'x' } } },
      sections: [section({ $when: 'not a test!' })],
    };

    expect(fieldAdvisories(template)).toEqual([
      expect.objectContaining({ code: 'field_unused', path: 'global.fields.spare' }),
    ]);
  });
});
