import { PublisherError } from '../utils/errors.js';
import { NEWS01_V1_0_0, type VersionedTemplate } from '../templates/NEWS01/1.0.0/template.js';

/**
 * Centralized versioned Template Registry.
 * Each website selects its template via `template_id` + `template_version` from WEBSITES config.
 */
const REGISTRY: Record<string, VersionedTemplate> = {
  'NEWS01@1.0.0': NEWS01_V1_0_0,
  // NEWS02@1.0.0 uses distinct templateId so multi-site tests can verify per-site template selection
  'NEWS02@1.0.0': {
    ...NEWS01_V1_0_0,
    templateId: 'NEWS02',
    version: '1.0.0'
  }
};

export function resolveTemplate(templateId: string, templateVersion: string): VersionedTemplate {
  const key = `${templateId.trim()}@${templateVersion.trim()}`;
  const found = REGISTRY[key];
  if (!found) {
    throw new PublisherError(
      'TEMPLATE_NOT_FOUND',
      `Template "${key}" is not registered in Worker template registry`,
      400,
      false
    );
  }
  return found;
}
