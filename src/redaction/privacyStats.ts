import type { EntityType, PrivacyStats, RedactedEntity } from './types';

/**
 * Summarizes redacted entity counts by type for the Privacy Receipt UI.
 * Safe to render or inspect because it contains only counts and types, never raw values.
 */
export function summarizePrivacyStats(entities: readonly RedactedEntity[]): PrivacyStats {
  const byType: Partial<Record<EntityType, number>> = {};
  let totalOccurrences = 0;

  for (const entity of entities) {
    totalOccurrences += entity.count;
    byType[entity.type] = (byType[entity.type] ?? 0) + 1;
  }

  return {
    totalOccurrences,
    uniqueEntities: entities.length,
    byType,
  };
}
