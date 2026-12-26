import { useMemo } from 'react';
import type { JsonValue, ScriptDataEntry, ScriptParam } from '../../../types';
import { checkSyntax } from '../../../core/scripting/scriptSandbox';
import { Button } from '../../common/Button';
import { CodeEditor } from '../../common/CodeEditor';
import { Select } from '../../common/Select';
import { TextInput } from '../../common/TextInput';
import { uniqueName } from './createDataEntry';
import type { EntryEditorProps } from './entryProps';
import { formatLoose, parseLoose } from './jsonText';
import { runActionNow } from './runBinding';

const PARAM_TYPES: Array<{ value: ScriptParam['type']; label: string }> = [
  { value: 'string', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'boolean', label: 'True / false' },
  { value: 'json', label: 'JSON' },
];

const defaultOf = (type: ScriptParam['type']): JsonValue => (type === 'number' ? 0 : type === 'boolean' ? false : type === 'string' ? '' : null);

/**
 * A script is a function body: it runs as (api, args). The editor checks the syntax as you type,
 * "Run now" runs it on its owner (edit mode: for real and undoable; view mode: in the sandbox),
 * and params are named values triggers can pass in (they arrive in `args`).
 */
export function ScriptEntryEditor({ entry, owner, onChange }: EntryEditorProps<ScriptDataEntry>) {
  const syntax = useMemo(() => checkSyntax(entry.source), [entry.source]);
  const setParams = (params: ScriptParam[]): void => onChange({ ...entry, params });
  const setParam = (index: number, patch: Partial<ScriptParam>): void => setParams(entry.params.map((p, i) => (i === index ? { ...p, ...patch } : p)));

  return (
    <>
      <CodeEditor value={entry.source} error={syntax.ok ? null : syntax.message} onChange={(source) => onChange({ ...entry, source }, 'source')} />
      <div className="hg-row">
        <Button
          variant="primary"
          disabled={!syntax.ok}
          title="Run this script on its owner now"
          onClick={() => runActionNow(owner, entry.id, { kind: 'runScript', scriptEntryId: entry.id }, `Run script "${entry.name}"`)}
        >
          Run now
        </Button>
        <span className="hg-hint">{syntax.ok ? 'Syntax OK' : 'Fix the syntax error to run it'}</span>
      </div>

      <div className="hg-params">
        <p className="hg-hint">Parameters (arrive in <code>args</code>)</p>
        {entry.params.map((param, index) => (
          <div className="hg-kv__row hg-kv__row--params" key={index}>
            <TextInput value={param.name} placeholder="name" onCommit={(name) => name.trim() && setParam(index, { name: name.trim() })} />
            <Select value={param.type} options={PARAM_TYPES} onChange={(type) => setParam(index, { type, default: defaultOf(type) })} />
            <TextInput value={formatLoose(param.default ?? null)} placeholder="default" onCommit={(text) => setParam(index, { default: parseLoose(text) })} />
            <Button variant="ghost" title="Remove parameter" onClick={() => setParams(entry.params.filter((_, i) => i !== index))}>×</Button>
          </div>
        ))}
        <Button onClick={() => setParams([...entry.params, { name: uniqueName('param', entry.params.map((p) => p.name)), type: 'string', default: '' }])}>+ Add parameter</Button>
      </div>
    </>
  );
}
