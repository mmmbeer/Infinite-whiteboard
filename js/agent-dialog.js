import { openModal } from "./ui.js";

export function showAgentEditor(api) {
  const boardId = api.inspectBoard().board.id;
  const form = document.createElement("div");
  form.className = "agent-editor";
  form.innerHTML = `<p class="modal-copy">Copy the board and editing instructions into your chat. Paste the returned JSON batch below.</p>
    <button type="button" class="button" data-copy>Copy board for chat</button>
    <label class="field"><span>Edit batch</span><textarea rows="8" spellcheck="false" placeholder='{"actions": []}'></textarea></label>
    <p aria-live="polite"></p>`;
  const status = form.querySelector("[aria-live]");
  const input = form.querySelector("textarea");
  form.querySelector("[data-copy]").onclick = async () => {
    const context = JSON.stringify({ instructions: "Return a JSON batch matching the schema. Include the active boardId. Use ref to name a new card within a batch.",
      ...api.inspectBoard(), schema: api.schema() }, null, 2);
    try { await navigator.clipboard.writeText(context); status.textContent = "Copied board and editing instructions."; }
    catch {
      const box = document.createElement("textarea"); box.readOnly = true; box.value = context; box.rows = 10;
      openModal({ title: "Copy board for chat", content: box, actions: [{label: "Done"}] });
      box.select();
    }
  };
  openModal({ title: "Agent editing", content: form, actions: [{ label: "Cancel" }, {label: "Apply batch", className: "primary", close: false,
    onClick: (_, close) => {
      try {
        const batch = JSON.parse(input.value);
        if (!batch || typeof batch !== "object" || Array.isArray(batch)) throw Error("Enter a JSON object containing actions.");
        api.applyBatch({ boardId, ...batch }); close();
      } catch (error) { status.textContent = error.message; }
    } }] });
}
