import type { Field, Values } from '../domain/types'
import { yes } from '../domain/forms'

export function FieldList({ fields, values, onChange }: { fields: Field[]; values: Values; onChange: (key: string, value: string | number) => void }) {
  return <div className="field-grid">
    {fields.filter(f => !f.when || values[f.when] === yes).map(f =>
      <label key={f.key} className={f.type === 'textarea' ? 'full' : undefined}>
        <span>{f.label}{f.required && ' *'}</span>
        {f.type === 'select' ? <select value={values[f.key] ?? ''} onChange={e => onChange(f.key, e.target.value)} required={f.required}>
          <option value="">Selecione</option>{f.options?.map(option => <option key={option}>{option}</option>)}
        </select> : f.type === 'textarea' ? <textarea value={values[f.key] ?? ''} onChange={e => onChange(f.key, e.target.value)} rows={3} /> :
          <input type={f.type ?? 'text'} value={values[f.key] ?? ''} required={f.required}
            min={f.type === 'number' ? 0 : undefined} step={f.step}
            onChange={e => onChange(f.key, f.type === 'number' && e.target.value !== '' ? e.target.valueAsNumber : e.target.value)} />}
      </label>)}
  </div>
}
