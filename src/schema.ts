import { isObject, resolveRef } from './openapi.js';
import type { OpenApiDocument } from './openapi.js';

export interface SchemaError {
  path: string;
  message: string;
}

function schemaTypes(schema: Record<string, unknown>): string[] {
  const type = schema.type;
  if (typeof type === 'string') return [type];
  if (Array.isArray(type)) return type.filter((item): item is string => typeof item === 'string');
  return [];
}

function matchesType(type: string, value: unknown): boolean {
  switch (type) {
    case 'object':
      return isObject(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number';
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    default:
      return true;
  }
}

function valueType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number' && Number.isInteger(value)) return 'integer';
  return typeof value;
}

function hasOwn(target: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

/**
 * Validate a value against the JSON Schema subset OpenAPI 3.x uses most:
 * type (including type arrays), nullable, enum, required, properties,
 * additionalProperties (false or a schema), pattern, min/max length,
 * minimum/maximum with exclusive bounds, multipleOf, min/max items,
 * min/max properties, allOf, anyOf, oneOf, and local $ref values.
 */
export function validateSchema(
  doc: OpenApiDocument,
  schemaInput: unknown,
  value: unknown,
  path = '$',
  depth = 0,
): SchemaError[] {
  if (depth > 40) return [];
  const schema = resolveRef(doc, schemaInput);
  if (schema === true || schema === undefined) return [];
  if (schema === false) return [{ path, message: 'value is not allowed by this schema' }];
  if (!isObject(schema)) return [];

  const errors: SchemaError[] = [];
  const types = schemaTypes(schema);

  if (value === null) {
    if (types.length > 0 && !types.includes('null') && schema.nullable !== true) {
      errors.push({ path, message: 'value is null but the schema does not allow null' });
    }
  } else if (types.length > 0 && !types.some((type) => matchesType(type, value))) {
    return [{ path, message: `expected ${types.join(' or ')} but found ${valueType(value)}` }];
  }

  if (Array.isArray(schema.enum)) {
    const serialized = JSON.stringify(value);
    if (!schema.enum.some((item) => JSON.stringify(item) === serialized)) {
      errors.push({ path, message: 'value is not one of the allowed enum values' });
    }
  }

  if (typeof value === 'string') {
    const length = [...value].length;
    if (typeof schema.minLength === 'number' && length < schema.minLength) {
      errors.push({ path, message: `string is shorter than minLength ${schema.minLength}` });
    }
    if (typeof schema.maxLength === 'number' && length > schema.maxLength) {
      errors.push({ path, message: `string is longer than maxLength ${schema.maxLength}` });
    }
    if (typeof schema.pattern === 'string') {
      try {
        if (!new RegExp(schema.pattern).test(value)) {
          errors.push({ path, message: `string does not match pattern ${schema.pattern}` });
        }
      } catch {
        // An invalid pattern in the spec is ignored rather than reported against every value.
      }
    }
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      errors.push({ path, message: `number is below minimum ${schema.minimum}` });
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      errors.push({ path, message: `number is above maximum ${schema.maximum}` });
    }
    if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) {
      errors.push({ path, message: `number is not greater than exclusiveMinimum ${schema.exclusiveMinimum}` });
    } else if (
      schema.exclusiveMinimum === true &&
      typeof schema.minimum === 'number' &&
      value <= schema.minimum
    ) {
      errors.push({ path, message: `number is not greater than minimum ${schema.minimum}` });
    }
    if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) {
      errors.push({ path, message: `number is not less than exclusiveMaximum ${schema.exclusiveMaximum}` });
    } else if (
      schema.exclusiveMaximum === true &&
      typeof schema.maximum === 'number' &&
      value >= schema.maximum
    ) {
      errors.push({ path, message: `number is not less than maximum ${schema.maximum}` });
    }
    if (typeof schema.multipleOf === 'number' && schema.multipleOf > 0) {
      const remainder = Math.abs(value % schema.multipleOf);
      const isMultiple = remainder < 1e-9 || Math.abs(remainder - schema.multipleOf) < 1e-9;
      if (!isMultiple) {
        errors.push({ path, message: `number is not a multiple of ${schema.multipleOf}` });
      }
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      errors.push({ path, message: `array has fewer than minItems ${schema.minItems} items` });
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      errors.push({ path, message: `array has more than maxItems ${schema.maxItems} items` });
    }
    if (schema.items !== undefined && !Array.isArray(schema.items)) {
      value.forEach((item, index) => {
        errors.push(...validateSchema(doc, schema.items, item, `${path}[${index}]`, depth + 1));
      });
    }
  }

  if (isObject(value)) {
    const keys = Object.keys(value);
    if (typeof schema.minProperties === 'number' && keys.length < schema.minProperties) {
      errors.push({ path, message: `object has fewer than minProperties ${schema.minProperties} properties` });
    }
    if (typeof schema.maxProperties === 'number' && keys.length > schema.maxProperties) {
      errors.push({ path, message: `object has more than maxProperties ${schema.maxProperties} properties` });
    }
    if (Array.isArray(schema.required)) {
      for (const field of schema.required) {
        if (typeof field === 'string' && !hasOwn(value, field)) {
          errors.push({ path: `${path}.${field}`, message: `missing required property "${field}"` });
        }
      }
    }
    const properties = isObject(schema.properties) ? schema.properties : undefined;
    if (properties) {
      for (const [key, propertySchema] of Object.entries(properties)) {
        if (hasOwn(value, key)) {
          errors.push(...validateSchema(doc, propertySchema, value[key], `${path}.${key}`, depth + 1));
        }
      }
    }
    for (const key of keys) {
      if (properties && hasOwn(properties, key)) continue;
      if (schema.additionalProperties === false) {
        errors.push({ path: `${path}.${key}`, message: `property "${key}" is not declared in the schema` });
      } else if (isObject(schema.additionalProperties)) {
        errors.push(...validateSchema(doc, schema.additionalProperties, value[key], `${path}.${key}`, depth + 1));
      }
    }
  }

  if (Array.isArray(schema.allOf)) {
    for (const sub of schema.allOf) {
      errors.push(...validateSchema(doc, sub, value, path, depth + 1));
    }
  }
  if (Array.isArray(schema.anyOf)) {
    const matches = schema.anyOf.filter((sub) => validateSchema(doc, sub, value, path, depth + 1).length === 0);
    if (matches.length === 0) errors.push({ path, message: 'value does not match any anyOf schema' });
  }
  if (Array.isArray(schema.oneOf)) {
    const matches = schema.oneOf.filter((sub) => validateSchema(doc, sub, value, path, depth + 1).length === 0);
    if (matches.length !== 1) {
      errors.push({ path, message: `value matches ${matches.length} oneOf schemas, expected exactly 1` });
    }
  }

  return errors;
}
