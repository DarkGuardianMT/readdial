// Messages between the background script and the side panel.

export const ACTION_CLICKED = 'readdial/action-clicked';

/** Sent when the toolbar button is clicked; the clicked tab can now be read (activeTab). */
export interface ActionClickedMessage {
  type: typeof ACTION_CLICKED;
  tabId: number;
}

export function isActionClickedMessage(value: unknown): value is ActionClickedMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { type?: unknown }).type === ACTION_CLICKED &&
    typeof (value as { tabId?: unknown }).tabId === 'number'
  );
}
