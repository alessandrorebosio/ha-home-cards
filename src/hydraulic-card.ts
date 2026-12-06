import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { HomeAssistant, fmt, moreInfo, num, registerCard } from "./ha";
import { editor } from "./editors";

export interface HydraulicCircuit {
  name: string;
  icon?: string;
  /** Flow in l/min. */
  flow?: string;
  /** Return water temperature. */
  return_temperature?: string;
  /** Heat delivered (W). */
  power?: string;
}

export interface HydraulicCardConfig {
  type: string;
  title?: string;
  source?: { name?: string; icon?: string; temperature?: string; outdoor?: string };
  buffer?: { name?: string; top?: string; bottom?: string };
  /** Supply (leaving) water temperature towards the circuits. */
  supply?: string;
  circuits: HydraulicCircuit[];
  /** Flow (l/min) considered "full speed" for the pipe animation. */
  max_flow?: number;
}

@customElement("home-hydraulic-card")
export class HydraulicCard extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: HydraulicCardConfig;

  setConfig(config: HydraulicCardConfig) {
    if (!config?.circuits?.length) throw new Error("Add at least one entry under 'circuits'");
    this.config = config;
  }

  getCardSize() {
    return 6;
  }

  getGridOptions() {
    return { columns: 12, rows: "auto" };
  }

  static getConfigElement() {
    return editor("home-hydraulic-card")();
  }

  static getStubConfig() {
    return { title: "Heating", circuits: [{ name: "Floor", flow: "sensor.flow" }] };
  }

  /** Animation duration for a pipe: faster with more flow, stopped at zero. */
  private speed(flow?: number): string | undefined {
    if (flow === undefined || flow <= 0.05) return undefined;
    const max = this.config!.max_flow ?? 25;
    const ratio = Math.min(1, flow / max);
    return `${(2.6 - ratio * 2).toFixed(2)}s`;
  }

  private pipe(flow?: number, vertical = false) {
    const d = this.speed(flow);
    return html`<div
      class="pipe ${vertical ? "v" : "h"} ${d ? "on" : "off"}"
      style=${d ? `--dur:${d}` : ""}
      aria-hidden="true"
    ></div>`;
  }

  /** Every block in the chain has the same shape: picture, name, value, detail. */
  private node(visual: unknown, label: string, value: string, entity?: string, sub?: string) {
    return html`<button class="node" @click=${() => moreInfo(this, entity)}>
      <div class="visual">${typeof visual === "string" ? html`<ha-icon .icon=${visual}></ha-icon>` : visual}</div>
      <div class="nlabel">${label}</div>
      <div class="nvalue">${value}</div>
      <div class="nsub">${sub ?? "\u00a0"}</div>
    </button>`;
  }

  private renderCircuit(c: HydraulicCircuit, supply?: number) {
    const h = this.hass!;
    const flow = num(h, c.flow);
    const ret = num(h, c.return_temperature);
    const power = num(h, c.power);
    const dT = supply !== undefined && ret !== undefined ? supply - ret : undefined;
    const active = flow !== undefined && flow > 0.05;
    return html`
      <div class="circuit ${active ? "active" : "idle"}">
        ${this.pipe(flow)}
        <button class="cname" @click=${() => moreInfo(this, c.power ?? c.flow)}>
          <ha-icon .icon=${c.icon ?? "mdi:radiator"}></ha-icon>
          <span>${c.name}</span>
        </button>
        <div class="metric" title="Flow">
          <span class="v">${fmt(flow, 1)}</span><span class="u">l/min</span>
        </div>
        <div class="metric" title="Return temperature / temperature drop">
          <span class="v">${fmt(ret, 1)}°</span><span class="u">Δ ${fmt(dT, 1)}°</span>
        </div>
        <div class="metric power" title="Heat delivered">
          <span class="v">${power === undefined ? "—" : fmt(power / 1000, 1)}</span><span class="u">kW</span>
        </div>
      </div>
    `;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const c = this.config;
    const h = this.hass;
    const src = num(h, c.source?.temperature);
    const outdoor = num(h, c.source?.outdoor);
    const top = num(h, c.buffer?.top);
    const bottom = num(h, c.buffer?.bottom);
    const supply = num(h, c.supply);
    const totalFlow = c.circuits.reduce((a, x) => a + (num(h, x.flow) ?? 0), 0);
    const totalPower = c.circuits.reduce((a, x) => a + (num(h, x.power) ?? 0), 0);

    return html`
      <ha-card>
        ${c.title
          ? html`<div class="head">
              <h1 class="title">${c.title}</h1>
              <div class="totals">
                <span>${fmt(totalFlow, 1, "l/min")}</span>
                <span class="dot"></span>
                <span>${fmt(totalPower / 1000, 1, "kW")}</span>
              </div>
            </div>`
          : nothing}
        <div class="chain">
          ${c.source
            ? html`${this.node(
                c.source.icon ?? "mdi:heat-pump-outline",
                c.source.name ?? "Heat pump",
                fmt(src, 0, "°C"),
                c.source.temperature,
                outdoor !== undefined ? `outside ${fmt(outdoor, 0, "°")}` : undefined,
              )}
              ${this.pipe(totalFlow)}`
            : nothing}
          ${c.buffer
            ? html`${this.node(
                html`<div class="tankbody"><div class="layer hot"></div><div class="layer cold"></div></div>`,
                c.buffer.name ?? "Buffer",
                fmt(top, 1, "°C"),
                c.buffer.top,
                `bottom ${fmt(bottom, 1, "°")}`,
              )}
              ${this.pipe(totalFlow)}`
            : nothing}
          ${this.node("mdi:thermometer-chevron-up", "Supply", fmt(supply, 1, "°C"), c.supply, `${fmt(totalFlow, 1)} l/min`)}
        </div>
        <div class="manifold">${c.circuits.map((x) => this.renderCircuit(x, supply))}</div>
      </ha-card>
    `;
  }

  static styles = css`
    :host {
      --pipe-hot: var(--error-color, #e8504a);
      --pipe-idle: var(--divider-color);
    }
    ha-card {
      padding: 16px;
    }
    button {
      all: unset;
      cursor: pointer;
      box-sizing: border-box;
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    .head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 12px;
    }
    .title {
      margin: 0;
      font-size: 1.15rem;
      font-weight: 500;
      color: var(--primary-text-color);
    }
    .totals {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.85rem;
      color: var(--secondary-text-color);
      font-variant-numeric: tabular-nums;
    }
    .dot {
      width: 4px;
      height: 4px;
      border-radius: 50%;
      background: currentColor;
    }
    .chain {
      display: flex;
      align-items: center;
      gap: 0;
      margin-bottom: 16px;
    }
    .node {
      flex: 0 0 auto;
      box-sizing: border-box;
      width: 92px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      padding: 10px 6px;
      border-radius: 16px;
      background: var(--secondary-background-color);
      text-align: center;
    }
    .visual {
      display: grid;
      place-items: center;
      height: 48px;
      margin-bottom: 2px;
    }
    .visual ha-icon {
      --mdc-icon-size: 28px;
      color: var(--primary-color);
    }
    .nlabel {
      font-size: 0.75rem;
      color: var(--secondary-text-color);
    }
    .nvalue {
      font-size: 1rem;
      font-weight: 600;
      color: var(--primary-text-color);
      font-variant-numeric: tabular-nums;
    }
    .nsub {
      font-size: 0.7rem;
      color: var(--secondary-text-color);
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .nvalue,
    .nlabel {
      white-space: nowrap;
    }
    .tankbody {
      width: 30px;
      height: 48px;
      border-radius: 10px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      box-shadow: inset 0 0 0 1px var(--divider-color);
    }
    .layer {
      flex: 1;
      display: grid;
      place-items: center;
      font-size: 0.72rem;
      font-weight: 600;
      color: #fff;
      font-variant-numeric: tabular-nums;
    }
    .layer.hot {
      background: color-mix(in srgb, var(--pipe-hot) 85%, transparent);
    }
    .layer.cold {
      background: color-mix(in srgb, var(--pipe-hot) 50%, var(--info-color, #4fa3e0));
    }
    .pipe {
      position: relative;
      background: var(--pipe-idle);
      border-radius: 3px;
      overflow: hidden;
    }
    .pipe.h {
      flex: 1 1 24px;
      min-width: 16px;
      height: 6px;
    }
    .pipe.on {
      background: color-mix(in srgb, var(--pipe-hot) 30%, transparent);
    }
    .pipe.on::after {
      content: "";
      position: absolute;
      inset: 0;
      width: 200%;
      background: repeating-linear-gradient(
        90deg,
        var(--pipe-hot) 0 8px,
        transparent 8px 20px
      );
      animation: flow var(--dur, 1.5s) linear infinite;
    }
    @keyframes flow {
      from {
        transform: translateX(-20px);
      }
      to {
        transform: translateX(0);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .pipe.on::after {
        animation: none;
      }
    }
    .manifold {
      display: flex;
      flex-direction: column;
      gap: 8px;
      border-left: 6px solid var(--pipe-idle);
      border-radius: 3px;
      padding-left: 0;
    }
    .circuit {
      display: grid;
      grid-template-columns: 28px minmax(90px, 1.4fr) repeat(3, minmax(56px, 1fr));
      align-items: center;
      gap: 8px;
      padding-right: 4px;
    }
    .circuit .pipe.h {
      width: 28px;
    }
    .cname {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.9rem;
      font-weight: 500;
      color: var(--primary-text-color);
    }
    .cname ha-icon {
      --mdc-icon-size: 20px;
      color: var(--secondary-text-color);
    }
    .active .cname ha-icon {
      color: var(--pipe-hot);
    }
    .metric {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      font-variant-numeric: tabular-nums;
    }
    .metric .v {
      font-size: 0.95rem;
      color: var(--primary-text-color);
    }
    .metric .u {
      font-size: 0.7rem;
      color: var(--secondary-text-color);
    }
    .idle .metric .v {
      color: var(--secondary-text-color);
    }
    .power .v {
      font-weight: 600;
    }
    @media (max-width: 420px) {
      .chain {
        flex-wrap: nowrap;
        overflow-x: auto;
      }
      .circuit {
        grid-template-columns: 20px minmax(80px, 1fr) repeat(3, minmax(48px, auto));
        gap: 6px;
      }
    }
  `;
}

registerCard("home-hydraulic-card", "Hydraulic schema", "Heat pump, buffer and heating circuits with live flow");

declare global {
  interface HTMLElementTagNameMap {
    "home-hydraulic-card": HydraulicCard;
  }
}
