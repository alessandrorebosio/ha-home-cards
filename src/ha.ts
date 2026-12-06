// Minimal subset of the Home Assistant frontend types these cards rely on.

export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_changed: string;
}

export interface HomeAssistant {
  states: Record<string, HassEntity>;
  callService(domain: string, service: string, data?: Record<string, unknown>): Promise<unknown>;
  locale?: { language: string };
  /** Localised state text, available in recent Home Assistant versions. */
  formatEntityState?(stateObj: HassEntity, state?: string): string;
  formatEntityAttributeValue?(stateObj: HassEntity, attribute: string, value?: unknown): string;
}

/** Action a card runs on tap: a keyword or an explicit service call. */
export type TapAction =
  | "toggle"
  | "more-info"
  | "run"
  | "none"
  | { service: string; data?: Record<string, unknown>; target?: Record<string, unknown> };

const ACTIVE = new Set([
  "on", "open", "opening", "closing", "playing", "home", "unlocked",
  "heat", "cool", "heat_cool", "auto", "dry", "fan_only", "cleaning", "armed_home",
]);

export const isActive = (s?: HassEntity) => !!s && ACTIVE.has(s.state);

export const domainOf = (entityId: string) => entityId.split(".")[0];

/** What a tap does when the card does not say. */
export const defaultTap = (entityId: string): TapAction => {
  const d = domainOf(entityId);
  if (["light", "switch", "fan", "input_boolean", "siren", "humidifier"].includes(d)) return "toggle";
  if (["scene", "script", "button", "input_button", "automation"].includes(d)) return "run";
  return "more-info";
};

export const runTap = async (el: HTMLElement, hass: HomeAssistant, entityId: string | undefined, action: TapAction) => {
  if (action === "none") return;
  if (typeof action === "object") {
    const [domain, service] = action.service.split(".");
    await hass.callService(domain, service, { ...(action.target ?? {}), ...(action.data ?? {}) });
    return;
  }
  if (!entityId) return;
  if (action === "more-info") return moreInfo(el, entityId);
  if (action === "run") return activate(hass, entityId);
  const d = domainOf(entityId);
  if (d === "cover") return hass.callService("cover", "toggle", { entity_id: entityId });
  if (d === "lock") return moreInfo(el, entityId); // never toggle a lock blindly
  return hass.callService("homeassistant", "toggle", { entity_id: entityId });
};

/** Localised state when Home Assistant provides it, a plain fallback otherwise. */
export const stateText = (hass: HomeAssistant, s?: HassEntity): string => {
  if (!s) return "—";
  if (hass.formatEntityState) return hass.formatEntityState(s);
  const unit = s.attributes.unit_of_measurement;
  return unit ? `${s.state} ${unit}` : s.state.replace(/_/g, " ");
};

/** Tap and long-press (more-info) on the same element. */
export const pressHandlers = (onTap: () => void, onHold: () => void, ms = 500) => {
  let timer: number | undefined;
  let held = false;
  return {
    down: (e: PointerEvent) => {
      if (e.button !== 0) return;
      held = false;
      timer = window.setTimeout(() => {
        held = true;
        onHold();
      }, ms);
    },
    up: () => {
      window.clearTimeout(timer);
      if (!held && timer !== undefined) onTap();
      timer = undefined;
    },
    cancel: () => {
      window.clearTimeout(timer);
      timer = undefined;
    },
    key: (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onTap();
      }
    },
  };
};

export const isAvailable = (s?: HassEntity): s is HassEntity =>
  !!s && s.state !== "unavailable" && s.state !== "unknown";

export const num = (hass: HomeAssistant, id?: string): number | undefined => {
  if (!id) return undefined;
  const s = hass.states[id];
  if (!isAvailable(s)) return undefined;
  const v = Number(s.state);
  return Number.isFinite(v) ? v : undefined;
};

export const fmt = (v: number | undefined, digits = 0, unit = ""): string =>
  v === undefined
    ? "—"
    : `${v.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits })}${unit ? " " + unit : ""}`;

/** Opens the standard more-info dialog for an entity. */
export const moreInfo = (el: HTMLElement, entityId?: string) => {
  if (!entityId) return;
  el.dispatchEvent(
    new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }),
  );
};

/** Runs whatever kind of entity is given: scene, script, button, switch... */
export const activate = (hass: HomeAssistant, entityId: string) => {
  const domain = entityId.split(".")[0];
  const service: Record<string, [string, string]> = {
    scene: ["scene", "turn_on"],
    script: ["script", "turn_on"],
    button: ["button", "press"],
    input_button: ["input_button", "press"],
    switch: ["switch", "turn_on"],
    light: ["light", "turn_on"],
    automation: ["automation", "trigger"],
  };
  const [d, s] = service[domain] ?? ["homeassistant", "turn_on"];
  return hass.callService(d, s, { entity_id: entityId });
};

export const registerCard = (type: string, name: string, description: string) => {
  const w = window as any;
  w.customCards = w.customCards || [];
  if (!w.customCards.some((c: any) => c.type === type)) {
    w.customCards.push({ type, name, description, preview: true });
  }
};

/**
 * Asks for confirmation in a small modal dialog that follows the theme.
 * Resolves true only when the user presses the confirm button.
 */
export const confirmAction = (text: string, confirmLabel = "Confirm", cancelLabel = "Cancel"): Promise<boolean> =>
  new Promise((resolve) => {
    const dialog = document.createElement("dialog");
    dialog.setAttribute("aria-label", text);
    dialog.innerHTML = `
      <style>
        .hc-confirm{border:none;padding:24px;border-radius:28px;max-width:min(320px,calc(100vw - 48px));
          background:var(--ha-card-background,var(--card-background-color,#fff));color:var(--primary-text-color,#1c1b1f);
          font-family:var(--ha-font-family-body,Roboto,system-ui,sans-serif);box-shadow:0 8px 32px rgba(0,0,0,.3)}
        .hc-confirm::backdrop{background:rgba(0,0,0,.45)}
        .hc-confirm p{margin:0 0 24px;font-size:1rem;line-height:1.5}
        .hc-confirm .row{display:flex;justify-content:flex-end;gap:8px}
        .hc-confirm button{all:unset;cursor:pointer;padding:10px 20px;border-radius:20px;font-size:.9rem;font-weight:500}
        .hc-confirm .cancel{color:var(--primary-color,#3f6fd8)}
        .hc-confirm .ok{background:var(--error-color,#db4437);color:#fff}
        .hc-confirm button:focus-visible{outline:2px solid var(--primary-color,#3f6fd8);outline-offset:2px}
      </style>
      <p></p>
      <div class="row"><button class="cancel"></button><button class="ok"></button></div>`;
    dialog.className = "hc-confirm";
    dialog.querySelector("p")!.textContent = text;
    dialog.querySelector<HTMLButtonElement>(".cancel")!.textContent = cancelLabel;
    dialog.querySelector<HTMLButtonElement>(".ok")!.textContent = confirmLabel;
    let result = false;
    const close = (v: boolean) => {
      result = v;
      dialog.close();
    };
    dialog.querySelector(".cancel")!.addEventListener("click", () => close(false));
    dialog.querySelector(".ok")!.addEventListener("click", () => close(true));
    dialog.addEventListener("click", (e) => e.target === dialog && close(false)); // tap outside
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(result);
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.querySelector<HTMLButtonElement>(".cancel")!.focus(); // the safe choice is the default
  });

/** Text for a confirmation option: true gives a generic question. */
export const confirmText = (confirmation: boolean | string | undefined, name: string) =>
  confirmation ? (typeof confirmation === "string" && confirmation !== "true" ? confirmation : `${name}?`) : undefined;
