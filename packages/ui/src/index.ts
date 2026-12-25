export const UI_PACKAGE_VERSION = '1.16.0';

// Delve design system (phase 15). Styles: import '@delve/ui/styles.css'; fonts: registerDelveFonts().
export { createDelveUi, type DelveUi } from './plugin';
export { registerDelveFonts, DELVE_FONT_FACES } from './fonts';

export {
  createDelveI18n,
  useI18n,
  installI18n,
  I18N_KEY,
  SUPPORTED_LOCALES,
  type DelveI18n,
  type UiLocale,
} from './i18n/i18n';
export { uiMessagesRu, uiMessagesEn } from './i18n/messages';

export {
  createPreferences,
  usePreferences,
  clampScale,
  parsePreferences,
  resolveTheme,
  DEFAULT_PREFERENCES,
  UI_SCALE_MIN,
  UI_SCALE_MAX,
  UI_SCALE_STEP,
  type UiPreferences,
  type ThemePreference,
  type PreferencesController,
} from './theme/preferences';

export { default as DuiIcon } from './icons/DuiIcon.vue';
export {
  registerIcons,
  getIcon,
  hasIcon,
  listIcons,
  isValidIconNode,
  GAME_ICON_NAMES,
} from './icons/registry';
export type { IconNode, IconElement } from './icons/types';

export { default as DuiActionGlyph } from './components/DuiActionGlyph.vue';
export { default as DuiButton } from './components/DuiButton.vue';
export { default as DuiIconButton } from './components/DuiIconButton.vue';
export { default as DuiSegmented } from './components/DuiSegmented.vue';
export { default as DuiField } from './components/DuiField.vue';
export { default as DuiTextField } from './components/DuiTextField.vue';
export { default as DuiNumberField } from './components/DuiNumberField.vue';
export { default as DuiTextArea } from './components/DuiTextArea.vue';
export { default as DuiSelect } from './components/DuiSelect.vue';
export { default as DuiCombobox } from './components/DuiCombobox.vue';
export { default as DuiCheckbox } from './components/DuiCheckbox.vue';
export { default as DuiSwitch } from './components/DuiSwitch.vue';
export { default as DuiRadioGroup } from './components/DuiRadioGroup.vue';
export { default as DuiSlider } from './components/DuiSlider.vue';
export { default as DuiColorPicker } from './components/DuiColorPicker.vue';
export { default as DuiFilePicker } from './components/DuiFilePicker.vue';
export { default as DuiTabs, type TabItem } from './components/DuiTabs.vue';
export { default as DuiAccordion } from './components/DuiAccordion.vue';
export { default as DuiAccordionItem } from './components/DuiAccordionItem.vue';
export { default as DuiPopover } from './components/DuiPopover.vue';
export { default as DuiDialog } from './components/DuiDialog.vue';
export { default as DuiBadge } from './components/DuiBadge.vue';
export { default as DuiAvatar } from './components/DuiAvatar.vue';
export { default as DuiProgressBar } from './components/DuiProgressBar.vue';
export { default as DuiSpinner } from './components/DuiSpinner.vue';
export { default as DuiEmptyState } from './components/DuiEmptyState.vue';
export { default as DuiKbd } from './components/DuiKbd.vue';
export { default as DuiDivider } from './components/DuiDivider.vue';
export { default as DuiLogo } from './components/DuiLogo.vue';
export { default as DuiEnrichedText } from './components/DuiEnrichedText.vue';
export {
  provideEnricherHandlers,
  provideEnricherOrigin,
  useEnricherHandlers,
  ENRICHER_HANDLERS_KEY,
  type EnricherActionHandlers,
  type EnricherOrigin,
  type EnricherPost,
  type EnricherReader,
} from './components/enricherBus';
export { normalizeHex } from './components/color';
export { parseNumberInput, clampNumber, stepNumber } from './components/numberField';
export { filterOptions, searchKey, type SelectOption } from './components/options';

export { default as DuiVirtualList } from './lists/DuiVirtualList.vue';
export { default as DuiTree } from './lists/DuiTree.vue';
export { virtualRange } from './lists/virtual';
export { flattenTree, type TreeNode, type FlatRow } from './lists/tree';

export { default as DuiOverlayRoot } from './overlay/DuiOverlayRoot.vue';
export { vTooltip, hideTooltip, type TooltipBinding } from './overlay/tooltip';
export {
  openContextMenu,
  openMenuAt,
  closeMenu,
  type MenuEntry,
  type MenuItem,
} from './overlay/menu';
export { pushToast, dismissToast, type ToastInput } from './overlay/toasts';
export { confirmDialog, type ConfirmOptions } from './overlay/confirm';
export { computePosition, type Placement, type Rect } from './overlay/position';

export { default as DuiWindowHost } from './windows/DuiWindowHost.vue';
export {
  useWindows,
  useWindowControls,
  createWindowManager,
  type WindowControl,
  type WindowManager,
  type WindowOpenOptions,
} from './windows/windows';
export { WindowStack, type WindowSpec, type WindowState } from './windows/windowStack';
