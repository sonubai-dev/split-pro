export type StudioInspectorTabId = 'motion' | 'look' | 'hooks' | 'audio';

export interface StudioInspectorTabSpec {
  id: StudioInspectorTabId;
  label: string;
  shortLabel: string;
}

export const STUDIO_INSPECTOR_TABS: StudioInspectorTabSpec[] = [
  { id: 'motion', label: 'Motion & Framing', shortLabel: 'Motion' },
  { id: 'look', label: 'Look & FX', shortLabel: 'Look & FX' },
  { id: 'hooks', label: 'Hooks & Captions', shortLabel: 'Hooks' },
  { id: 'audio', label: 'Audio & Export', shortLabel: 'Audio' },
];

export function getStudioInspectorTabs(): StudioInspectorTabSpec[] {
  return STUDIO_INSPECTOR_TABS;
}

export function isInspectorSectionVisible(
  activeTab: StudioInspectorTabId,
  sectionTab: StudioInspectorTabId,
  filterByTab: boolean
): boolean {
  if (!filterByTab) return true;
  return activeTab === sectionTab;
}
