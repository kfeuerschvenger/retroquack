import { MAX_NAME_LENGTH } from '@retroquack/shared';
import { es } from '../ui/es.ts';

export function NameField({ value, onChange }: Readonly<{ value: string; onChange: (name: string) => void }>) {
  return (
    <label className="field">
      <span>{es.entry.name}</span>
      <input type="text" value={value} maxLength={MAX_NAME_LENGTH} autoComplete="nickname" onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
