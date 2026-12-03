import { escapeHtml } from "./utils.js";

export const icon = name => `<svg class="ui-icon" aria-hidden="true" focusable="false"><use href="../assets/lucide.svg#${name}"/></svg>`;

export function tool(name, label, attributes, showLabel = false) {
  const text = escapeHtml(label);
  return `<button type="button" class="inspector-tool${showLabel ? " labeled" : ""}" aria-label="${text}" title="${text}" ${attributes}>${icon(name)}${showLabel ? `<span>${text}</span>` : ""}</button>`;
}
