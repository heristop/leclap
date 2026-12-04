// One builder form input, picked by the field's control (template-form-fields.logic.ts): a declared colour
// gets the colour picker, a number the numeric field, an on/off toggle a switch, any other enum a select, a
// url/media a URL input; anything else keeps the text input / textarea it always had.
import clsx from 'clsx';
import {
  ColorPicker,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from '@/presentation/components/ui';
import { NO_MIN, NumberField } from '@/presentation/components/ui/NumberField';
import { fieldValueText } from '@/core/fields';
import { fieldControl, toggleAnswer, toggleChecked, type FormFieldModel } from './template-form-fields.logic';

export interface FieldInputProps {
  field: FormFieldModel;
  value: string;
  hasError: boolean;
  placeholder: string;
  fieldId: string;
  errorId: string;
  onChange: (value: string) => void;
  /** Only a switch reads it: a toggle forced off by its unfilmed clip cannot be turned on. */
  disabled?: boolean;
}

const ERROR_CLASS =
  'border-[var(--color-error)]/50 bg-[var(--color-error)]/10 focus-visible:border-[var(--color-error)] focus-visible:outline-none';

// What an empty typed input shows: the template's default, so the viewer sees what they would get.
const shownValue = (field: FormFieldModel, value: string): string =>
  value === '' && field.contract?.default !== undefined ? fieldValueText(field.contract.default) : value;

const TextArea = ({ field, value, hasError, placeholder, fieldId, errorId, onChange }: FieldInputProps) => (
  <textarea
    id={fieldId}
    value={value}
    onChange={(e) => {
      onChange(e.target.value);
    }}
    placeholder={placeholder}
    maxLength={field.maxLength}
    rows={3}
    aria-required
    aria-invalid={hasError}
    aria-describedby={hasError ? errorId : undefined}
    className={clsx(
      'w-full resize-none rounded-lg border px-3 py-2 text-foreground placeholder:text-gray-500 transition-colors focus-visible:outline-none',
      hasError ? ERROR_CLASS : 'field-focus-gradient border-divider bg-surface-2'
    )}
  />
);

const EnumSelect = ({ field, value, hasError, fieldId, errorId, placeholder, onChange }: FieldInputProps) => (
  <Select value={shownValue(field, value) || undefined} onValueChange={onChange}>
    <SelectTrigger
      id={fieldId}
      aria-required
      aria-invalid={hasError}
      aria-describedby={hasError ? errorId : undefined}
      className={hasError ? ERROR_CLASS : undefined}
    >
      <SelectValue placeholder={placeholder} />
    </SelectTrigger>
    <SelectContent>
      {(field.contract?.options ?? []).map((option) => (
        <SelectItem key={option} value={option}>
          {option}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

// Empty (no value, no default) stays empty rather than showing 0; without a declared min, negatives are fine.
const NumberInput = ({ field, value, hasError, fieldId, errorId, onChange }: FieldInputProps) => {
  const text = shownValue(field, value).trim();
  const parsed = text === '' ? null : Number(text);

  return (
    <NumberField
      id={fieldId}
      value={parsed !== null && Number.isFinite(parsed) ? parsed : null}
      min={field.contract?.min ?? NO_MIN}
      max={field.contract?.max}
      aria-required
      aria-invalid={hasError}
      aria-describedby={hasError ? errorId : undefined}
      onChange={(next) => {
        onChange(String(next));
      }}
      onEmpty={() => {
        onChange('');
      }}
    />
  );
};

const PlainInput = ({ field, value, hasError, placeholder, fieldId, errorId, onChange }: FieldInputProps) => (
  <Input
    id={fieldId}
    type={fieldControl(field) === 'url' ? 'url' : 'text'}
    value={value}
    onChange={(e) => {
      onChange(e.target.value);
    }}
    placeholder={field.contract?.default === undefined ? placeholder : fieldValueText(field.contract.default)}
    maxLength={field.maxLength}
    aria-required
    aria-invalid={hasError}
    aria-describedby={hasError ? errorId : undefined}
    className={hasError ? ERROR_CLASS : ''}
  />
);

// The line under a switch says its state ("Included" / "Left out"), so the switch is described by it.
const ToggleSwitch = ({ field, value, fieldId, errorId, disabled, onChange }: FieldInputProps) => (
  <Switch
    id={fieldId}
    checked={toggleChecked(field, value)}
    disabled={disabled}
    aria-describedby={errorId}
    onCheckedChange={(checked) => {
      onChange(toggleAnswer(checked));
    }}
  />
);

export const FieldInput = (props: FieldInputProps) => {
  const { field, value, fieldId, onChange } = props;
  const control = fieldControl(field);

  // A list or object field is written as text too (template-form-fields.logic.ts reads it).
  if (control === 'textarea' || control === 'json') return <TextArea {...props} />;

  if (control === 'switch') return <ToggleSwitch {...props} />;

  if (control === 'select') return <EnumSelect {...props} />;

  if (control === 'number') return <NumberInput {...props} />;

  if (control === 'color') {
    return <ColorPicker id={fieldId} value={shownValue(field, value)} onChange={onChange} hideVariables />;
  }

  return <PlainInput {...props} />;
};
