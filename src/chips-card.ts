import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  HomeAssistant,
  TapAction,
  confirmAction,
  confirmText,
  defaultTap,
  domainOf,
  isActive,
  isAvailable,
  pressHandlers,
  registerCard,
  runTap,
  stateText,
} from "./ha";
import { editor } from "./editors";

/**
 * A row of small rounded chips: entity states (temperature, alarm, people) and
 * one-tap actions (scenes, scripts). Replaces Mushroom chips.
 */
export interface Chip {
  entity?: string;
  icon?: string;
  /** Text instead of the state. Use "" for an icon-only chip. */
  content?: string;
  /** Show the entity name before the state. */
  show_name?: boolean;
  name?: string;
  /** Icon colour when the entity is active (CSS colour or theme variable). */
  color?: string;
  tap_action?: TapAction;
  hold_action?: TapAction;
  /** Ask before running the tap action: true or the question to show. */
  confirmation?: boolean | string;
  confirm_label?: string;
}

export interface ChipsCardConfig {
  type: string;
  chips: Chip[];
  /** start (default), center, end or justify. */
  alignment?: "start" | "center" | "end" | "justify";
}

const FALLBACK_ICON: Record<string, string> = {
  scene: "mdi:palette",
  script: "mdi:script-text-play",
  button: "mdi:gesture-tap-button",
  person: "mdi:account",
  sensor: "mdi:eye",
  binary_sensor: "mdi:checkbox-blank-circle-outline",
  light: "mdi:lightbulb",
  switch: "mdi:toggle-switch-variant",
  weather: "mdi:weather-partly-cloudy",
  alarm_control_panel: "mdi:shield-home",
};

const WEATHER_ICON: Record<string, string> = {
  "clear-night": "mdi:weather-night",
  cloudy: "mdi:weather-cloudy",
  fog: "mdi:weather-fog",
  hail: "mdi:weather-hail",
  lightning: "mdi:weather-lightning",
  "lightning-rainy": "mdi:weather-lightning-rainy",
  partlycloudy: "mdi:weather-partly-cloudy",
  pouring: "mdi:weather-pouring",
  rainy: "mdi:weather-rainy",
  snowy: "mdi:weather-snowy",
  "snowy-rainy": "mdi:weather-snowy-rainy",
  sunny: "mdi:weather-sunny",
  windy: "mdi:weather-windy",
  exceptional: "mdi:alert-circle-outline",
};

@customElement("home-chips-card")
export class ChipsCard extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: ChipsCardConfig;
  private handlers = new Map<number, ReturnType<typeof pressHandlers>>();

  setConfig(config: ChipsCardConfig) {
    if (!config || !Array.isArray(config.chips)) throw new Error("Set 'chips'");
    this.config = config;
    this.handlers.clear();
  }

  getCardSize() {
    return 1;
  }

  getGridOptions() {
    return { columns: 12, rows: 1 };
  }

  static getConfigElement() {
    return editor("home-chips-card")();
  }

  static getStubConfig() {
    return { chips: [{ entity: "sun.sun" }] };
  }

  private press(i: number, chip: Chip) {
    let h = this.handlers.get(i);
    if (!h) {
      const tap = async () => {
        const action = chip.tap_action ?? (chip.entity ? defaultTap(chip.entity) : "none");
        const name = chip.name ?? (chip.entity ? this.hass!.states[chip.entity]?.attributes.friendly_name : undefined) ?? chip.content ?? "";
        const question = action !== "more-info" ? confirmText(chip.confirmation, name) : undefined;
        if (question && !(await confirmAction(question, chip.confirm_label))) return;
        void runTap(this, this.hass!, chip.entity, action);
      };
      const hold = () => void runTap(this, this.hass!, chip.entity, chip.hold_action ?? "more-info");
      h = pressHandlers(tap, hold);
      this.handlers.set(i, h);
    }
    return h;
  }

  private chip(chip: Chip, i: number) {
    const h = this.hass!;
    const s = chip.entity ? h.states[chip.entity] : undefined;
    const d = chip.entity ? domainOf(chip.entity) : "";
    const icon =
      chip.icon ??
      (d === "weather" && s ? WEATHER_ICON[s.state] : undefined) ??
      s?.attributes.icon ??
      FALLBACK_ICON[d] ??
      "mdi:gesture-tap";
    let text: string;
    if (chip.content !== undefined) text = chip.content;
    else if (!s) text = chip.entity ? "—" : "";
    else if (["scene", "script", "button", "input_button"].includes(d)) text = chip.name ?? s.attributes.friendly_name ?? "";
    else if (d === "weather") text = `${s.attributes.temperature ?? ""}${s.attributes.temperature_unit ?? "°"}`;
    else text = stateText(h, s);
    if (chip.show_name && s && !["scene", "script", "button", "input_button"].includes(d))
      text = `${chip.name ?? s.attributes.friendly_name}: ${text}`;
    const on = s ? isActive(s) || d === "sensor" || d === "weather" : true;
    const p = this.press(i, chip);
    return html`<div
      class="chip ${on ? "on" : ""} ${s && !isAvailable(s) ? "off" : ""} ${text ? "" : "icon-only"}"
      role="button"
      tabindex="0"
      aria-label=${chip.name ?? s?.attributes.friendly_name ?? text ?? icon}
      style=${chip.color ? `--chip-color:${chip.color}` : ""}
      @pointerdown=${p.down}
      @pointerup=${p.up}
      @pointerleave=${p.cancel}
      @pointercancel=${p.cancel}
      @keydown=${p.key}
      @contextmenu=${(e: Event) => e.preventDefault()}
    >
      <ha-icon .icon=${icon}></ha-icon>
      ${text ? html`<span>${text}</span>` : nothing}
    </div>`;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    return html`<div class="chips ${this.config.alignment ?? "start"}">${this.config.chips.map((c, i) => this.chip(c, i))}</div>`;
  }

  static styles = css`
    :host {
      display: block;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .center {
      justify-content: center;
    }
    .end {
      justify-content: flex-end;
    }
    .justify {
      justify-content: space-between;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 36px;
      padding: 0 14px 0 10px;
      box-sizing: border-box;
      border-radius: 18px;
      background: var(--ha-card-background, var(--card-background-color, #fff));
      box-shadow: var(--ha-card-box-shadow, none);
      border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
      font-size: 0.85rem;
      font-weight: 500;
      color: var(--primary-text-color);
      cursor: pointer;
      user-select: none;
      white-space: nowrap;
      -webkit-tap-highlight-color: transparent;
      transition: background 0.15s, transform 0.1s;
      font-variant-numeric: tabular-nums;
    }
    .chip:hover {
      background: color-mix(in srgb, var(--primary-text-color) 5%, var(--ha-card-background, var(--card-background-color, #fff)));
    }
    .chip:active {
      transform: scale(0.97);
    }
    .chip:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .icon-only {
      width: 36px;
      padding: 0;
      justify-content: center;
    }
    ha-icon {
      --mdc-icon-size: 18px;
      color: var(--secondary-text-color);
    }
    .on ha-icon {
      color: var(--chip-color, var(--primary-color));
    }
    .off {
      opacity: 0.5;
    }
  `;
}

registerCard("home-chips-card", "Chips", "A row of compact state and action chips");

declare global {
  interface HTMLElementTagNameMap {
    "home-chips-card": ChipsCard;
  }
}
