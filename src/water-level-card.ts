import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { HomeAssistant, fmt, moreInfo, num, registerCard } from "./ha";
import { editor } from "./editors";

export interface WaterLevelEntity {
  entity: string;
  name?: string;
  icon?: string;
  min?: number;
  max: number;
  /** Level at or above which the tank is shown as warning (orange). */
  warning_above?: number;
  /** Level at or above which the tank is shown as alert (red), e.g. a well that floods. */
  alert_above?: number;
  /** Level at or below which the tank is shown as alert, e.g. a tank running dry. */
  alert_below?: number;
}

export interface WaterLevelCardConfig {
  type: string;
  title?: string;
  /** Unit shown under the percentage. Defaults to the entity unit. */
  unit?: string;
  entities: WaterLevelEntity[];
}

type Level = "ok" | "warning" | "alert" | "off";

@customElement("home-water-level-card")
export class WaterLevelCard extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: WaterLevelCardConfig;

  setConfig(config: WaterLevelCardConfig) {
    if (!config?.entities?.length) throw new Error("Add at least one entry under 'entities'");
    for (const e of config.entities) {
      if (!e.entity) throw new Error("Every entry needs an 'entity'");
      if (typeof e.max !== "number") throw new Error(`'${e.entity}' needs a numeric 'max'`);
    }
    this.config = config;
  }

  getCardSize() {
    return 4;
  }

  getGridOptions() {
    return { columns: 12, rows: 4, min_rows: 3 };
  }

  static getConfigElement() {
    return editor("home-water-level-card")();
  }

  static getStubConfig() {
    return { title: "Wells", entities: [{ entity: "sensor.example_level", max: 2000 }] };
  }

  private level(e: WaterLevelEntity, v?: number): Level {
    if (v === undefined) return "off";
    if (e.alert_above !== undefined && v >= e.alert_above) return "alert";
    if (e.alert_below !== undefined && v <= e.alert_below) return "alert";
    if (e.warning_above !== undefined && v >= e.warning_above) return "warning";
    return "ok";
  }

  private renderTank(e: WaterLevelEntity) {
    const hass = this.hass!;
    const s = hass.states[e.entity];
    const v = num(hass, e.entity);
    const min = e.min ?? 0;
    const pct = v === undefined ? 0 : Math.max(0, Math.min(100, ((v - min) / (e.max - min)) * 100));
    const lvl = this.level(e, v);
    const unit = this.config!.unit ?? s?.attributes.unit_of_measurement ?? "";
    const name = e.name ?? s?.attributes.friendly_name ?? e.entity;
    const marks = [e.warning_above, e.alert_above, e.alert_below]
      .filter((m): m is number => m !== undefined)
      .map((m) => ((m - min) / (e.max - min)) * 100);

    return html`
      <button
        class="tank ${lvl}"
        @click=${() => moreInfo(this, e.entity)}
        aria-label="${name}: ${v === undefined ? "unavailable" : `${Math.round(pct)}%`}"
      >
        <div class="vessel">
          <div class="water" style="height:${pct}%">
            <svg class="wave" viewBox="0 0 120 10" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 5 Q 15 0 30 5 T 60 5 T 90 5 T 120 5 V10 H0 Z" />
            </svg>
          </div>
          ${marks.map((m) => html`<div class="mark" style="bottom:${m}%"></div>`)}
          <div class="pct">${v === undefined ? "—" : `${Math.round(pct)}%`}</div>
        </div>
        <div class="name">
          ${e.icon ? html`<ha-icon .icon=${e.icon}></ha-icon>` : nothing}<span>${name}</span>
        </div>
        <div class="value">${fmt(v, 0, unit)}</div>
      </button>
    `;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    return html`
      <ha-card>
        ${this.config.title ? html`<h1 class="title">${this.config.title}</h1>` : nothing}
        <div class="row">${this.config.entities.map((e) => this.renderTank(e))}</div>
      </ha-card>
    `;
  }

  static styles = css`
    :host {
      --tank-ok: var(--primary-color);
      --tank-warning: var(--warning-color, #f6a23c);
      --tank-alert: var(--error-color, #e8504a);
    }
    ha-card {
      height: 100%;
      padding: 16px;
      box-sizing: border-box;
    }
    .title {
      margin: 0 0 12px;
      font-size: 1.15rem;
      font-weight: 500;
      color: var(--primary-text-color);
    }
    .row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(52px, 1fr));
      gap: 8px;
    }
    .tank {
      all: unset;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      min-width: 0;
      border-radius: 12px;
      padding: 2px;
    }
    .tank:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .vessel {
      position: relative;
      width: 100%;
      max-width: 72px;
      height: 140px;
      border-radius: 14px;
      background: var(--secondary-background-color);
      overflow: hidden;
      box-shadow: inset 0 0 0 1px var(--divider-color);
    }
    .water {
      --c: var(--tank-ok);
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      background: linear-gradient(to top, var(--c), color-mix(in srgb, var(--c) 70%, white));
      transition: height 0.8s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .warning .water {
      --c: var(--tank-warning);
    }
    .alert .water {
      --c: var(--tank-alert);
    }
    .wave {
      position: absolute;
      top: -9px;
      left: 0;
      width: 200%;
      height: 10px;
      fill: color-mix(in srgb, var(--c) 70%, white);
      animation: drift 6s linear infinite;
    }
    @keyframes drift {
      to {
        transform: translateX(-50%);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .wave {
        animation: none;
      }
      .water {
        transition: none;
      }
    }
    .mark {
      position: absolute;
      left: 0;
      right: 0;
      border-top: 1.5px dashed var(--secondary-text-color);
      opacity: 0.6;
    }
    .pct {
      position: absolute;
      left: 50%;
      top: 50%;
      transform: translate(-50%, -50%);
      padding: 2px 7px;
      border-radius: 10px;
      background: color-mix(in srgb, var(--card-background-color, #fff) 82%, transparent);
      font-weight: 600;
      font-size: 0.85rem;
      font-variant-numeric: tabular-nums;
      color: var(--primary-text-color);
    }
    .off .vessel {
      opacity: 0.45;
    }
    .name {
      display: flex;
      align-items: center;
      gap: 4px;
      font-size: 0.85rem;
      color: var(--primary-text-color);
      text-align: center;
    }
    .name ha-icon {
      --mdc-icon-size: 16px;
      color: var(--secondary-text-color);
    }
    .value {
      white-space: nowrap;
      font-size: 0.72rem;
      color: var(--secondary-text-color);
      font-variant-numeric: tabular-nums;
    }
  `;
}

registerCard("home-water-level-card", "Water level", "Wells and tanks drawn as vessels that fill up");

declare global {
  interface HTMLElementTagNameMap {
    "home-water-level-card": WaterLevelCard;
  }
}
