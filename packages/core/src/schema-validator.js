import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCHEMAS_DIR = path.resolve(__dirname, '../../../schemas');

const contentSchema = JSON.parse(
  fs.readFileSync(path.join(SCHEMAS_DIR, 'CONTENT_SCHEMA.json'), 'utf8')
);
const websiteConfigSchema = JSON.parse(
  fs.readFileSync(path.join(SCHEMAS_DIR, 'website.config.schema.json'), 'utf8')
);

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

const validateContentFn = ajv.compile(contentSchema);
const validateWebsiteConfigFn = ajv.compile(websiteConfigSchema);

export function validateArticleSchema(article) {
  const valid = validateContentFn(article);
  return {
    valid: Boolean(valid),
    errors: valid
      ? []
      : (validateContentFn.errors || []).map((err) => ({
          path: err.instancePath || '/',
          message: err.message || 'Schema validation error',
          keyword: err.keyword
        }))
  };
}

export function validateWebsiteConfig(config) {
  const valid = validateWebsiteConfigFn(config);
  return {
    valid: Boolean(valid),
    errors: valid
      ? []
      : (validateWebsiteConfigFn.errors || []).map((err) => ({
          path: err.instancePath || '/',
          message: err.message || 'Website config validation error',
          keyword: err.keyword
        }))
  };
}

export { contentSchema, websiteConfigSchema };
