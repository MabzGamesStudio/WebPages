import type { PresetConfig, PresetDefinition, PresetFieldSchema, PresetResult, Vec2 } from '../../types';
import { analyzeCodebase } from '../analysis/jsAnalyzer';
import { buildCodeGraph } from '../codebase/graphBuilder';
import { PresetConfigError } from './errors';
import { decodeFolderValue } from './fileValues';
import { booleanField, defaultsOf, resolveFields, stringField } from './presetHelpers';
import { SAMPLE_CODEBASE } from './sampleCodebase';

const FIELDS: PresetFieldSchema[] = [
  { key: 'folder', label: 'Code folder', type: 'file', source: 'codeFolder', default: '' },
  { key: 'variables', label: 'Variables', type: 'boolean', default: true },
  { key: 'nested', label: 'Nested functions', type: 'boolean', default: true },
  { key: 'packages', label: 'External packages', type: 'boolean', default: false },
  { key: 'external', label: 'References to other files', type: 'boolean', default: true },
  { key: 'overviews', label: 'Overview graphs (data, APIs, triggers, interactions)', type: 'boolean', default: true },
];

function generate(config: PresetConfig, origin: Vec2): PresetResult {
  const values = resolveFields(FIELDS, config);
  const folder = stringField(values, 'folder');
  const files = folder === '' ? SAMPLE_CODEBASE : decodeFolderValue(folder).files;
  if (files.length === 0) throw new PresetConfigError('There are no JavaScript files in that folder.');
  return buildCodeGraph(
    files,
    analyzeCodebase(files),
    {
      variables: booleanField(values, 'variables'),
      nested: booleanField(values, 'nested'),
      packages: booleanField(values, 'packages'),
      external: booleanField(values, 'external'),
      overviews: booleanField(values, 'overviews'),
    },
    origin,
  );
}

export const codebasePreset: PresetDefinition = {
  id: 'codebase',
  name: 'JavaScript codebase',
  description: 'Choose a folder of JavaScript / TypeScript. Starts with its folders and files; double click to go inside.',
  fields: FIELDS,
  defaultConfig: defaultsOf(FIELDS),
  generate,
};
