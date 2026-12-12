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
  const cleanId = (templateId || 'NEWS01').trim();
  const cleanVer = (templateVersion || '1.0.0').trim() || '1.0.0';
  const key = `${cleanId}@${cleanVer}`;
  // Built-in Worker templates are NEWS01 / NEWS02; any Custom Template Studio name
  // (e.g. "Custom WP Template", "Elysian Biophilic") is overlaid by Local CMS after finalize,
  // so safely fall back to NEWS01@1.0.0 instead of throwing TEMPLATE_NOT_FOUND.
  return REGISTRY[key] || NEWS01_V1_0_0;
}
