import type { ShowToastInput } from '../../../shared/hooks/useActionToast';
import { getStudyProfile, toggleFavoriteFormula } from '../services/studyStorage';
import { getFormulaById } from './studyDocumentBuilder';

/**
 * Unified favorite formula toggle + deluxe stacked toast flow shared across
 * FormulasScreen, FormulaDetailScreen, StudyHubScreen, and NotebookScreen.
 *
 * - Add: warm Gold pill ("Salvată în Caiet → Formule") with formula title subtitle.
 * - Remove: Coral/Rose pill ("Scoasă din favorite") with formula title subtitle
 *   and an idempotent "Anulează" button that restores the formula and transitions
 *   cleanly into a Lime confirmation pill ("Pusă la loc în Caiet").
 */
export function toggleFormulaFavoriteWithToast(
  formulaId: string,
  showToast: (input: ShowToastInput) => void,
): boolean {
  const added = toggleFavoriteFormula(formulaId);
  const title = getFormulaById(formulaId)?.title;

  if (added) {
    showToast({
      message: 'Salvată în Caiet → Formule',
      subtitle: title,
      tone: 'gold',
      durationMs: 2200,
    });
    return true;
  }

  showToast({
    message: 'Scoasă din favorite',
    subtitle: title,
    tone: 'rose',
    actionLabel: 'Anulează',
    durationMs: 3400,
    onAction: () => {
      if (!getStudyProfile().favoriteFormulaIds.includes(formulaId)) {
        toggleFavoriteFormula(formulaId);
      }
      showToast({
        message: 'Pusă la loc în Caiet',
        subtitle: title,
        tone: 'lime',
        durationMs: 1700,
      });
    },
  });
  return false;
}
