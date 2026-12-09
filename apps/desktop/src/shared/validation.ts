import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import healthSchema from '../../../../shared/schema/sidecar.health.schema.json';
import scanSchema from '../../../../shared/schema/sidecar.scan.schema.json';
import extractSchema from '../../../../shared/schema/sidecar.extract.schema.json';
import projectSchema from '../../../../shared/schema/project.sfmproj.schema.json';
import v2Schema from '../../../../shared/schema/v2.schema.json';
import type { V2NodeConfig, V2ProjectExtensions } from './v2-contracts';
import type { ErrorObject } from 'ajv';
import type { Project, SidecarExtract, SidecarHealth, SidecarScan } from './contracts';

export function createValidator() {
  const ajv = new Ajv2020();
  addFormats(ajv);
  return ajv;
}

export const validateHealth = createValidator().compile<SidecarHealth>(healthSchema);
export const validateScan = createValidator().compile<SidecarScan>(scanSchema);

export const validateExtract = createValidator().compile<SidecarExtract>(extractSchema);
const projectValidator = new Ajv2020({ allErrors: true, ownProperties: true });
addFormats(projectValidator);
export const validateProject = projectValidator.compile<Project>(projectSchema);

const v2Validator = new Ajv2020({ allErrors: true, ownProperties: true, allowUnionTypes: true });
v2Validator.addSchema(v2Schema);
const v2Definition = (name: string) => ({ $ref: `${v2Schema.$id}#/$defs/${name}` });
export const validateV2Extensions = v2Validator.compile<V2ProjectExtensions>(v2Definition('V2ProjectExtensions'));
export const validateV2NodeConfig = v2Validator.compile<V2NodeConfig>(v2Definition('V2NodeConfig'));

export function describeSchemaError(error: ErrorObject, basePath = '') {
  const path = (basePath + error.instancePath) || '/';
  if (error.keyword === 'required') return `${path}：缺少字段 ${error.params.missingProperty}`;
  if (error.keyword === 'additionalProperties') return `${path}：不支持字段 ${error.params.additionalProperty}`;
  if (error.keyword === 'pattern' && basePath) return `${path}：格式须符合 ${error.params.pattern}`;
  return `${path}：值不符合约束（${error.keyword}）`;
}

const v2NodeValidators = new Map(Object.entries(v2Schema.$defs).flatMap(([name, definition]) => {
  if (!('properties' in definition) || !('nodeType' in definition.properties)) return [];
  return [[definition.properties.nodeType.const, v2Validator.compile(v2Definition(name))] as const];
}));

export function validateV2ProjectParts(project: Project): string[] {
  if (project.meta.mode !== 'v2') return [];
  const errors: string[] = [];
  if (!validateV2Extensions(project.v2Extensions)) {
    errors.push(...(validateV2Extensions.errors ?? []).map(error => describeSchemaError(error, '/v2Extensions')));
  }
  project.tracks.forEach((track, trackIndex) => track.checkpoints.forEach((node, nodeIndex) => {
    const path = `/tracks/${trackIndex}/checkpoints/${nodeIndex}/v2`;
    if (!node.v2) {
      errors.push(`${path}：V2 节点缺少配置`);
      return;
    }
    const nodeType = node.v2.nodeType;
    const validate = typeof nodeType === 'string' ? v2NodeValidators.get(nodeType) : undefined;
    if (!validate) {
      errors.push(`${path}/nodeType：请选择有效的 V2 节点类型`);
    } else if (!validate(node.v2)) {
      errors.push(...(validate.errors ?? []).map(error => describeSchemaError(error, path)));
    }
  }));
  return errors;
}
