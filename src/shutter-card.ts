import { LitElement, css, html, nothing, svg } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { HomeAssistant, activate, isAvailable, moreInfo, registerCard } from "./ha";
import { editor } from "./editors";

export interface Shutter {
  name: string;
  /** Entity run to open: scene, script, button, switch... */
  open?: string;
  /** Entity run to close. */
  close?: string;
  /**
   * Entity telling whether the shutter is open: "on"/"open" = open.
   * Either a real sensor (binary_sensor, cover) or an input_boolean that
   * the card keeps in step with the last command it sent.
   */
  state?: string;
  /** Draws a door (taller, single leaf) instead of a window. */
  door?: boolean;
}

export interface ShutterCardConfig {
  type: string;
  title?: string;
  shutters: Shutter[];
  /** Whole-house actions shown as buttons at the top. */
  all_open?: string;
  all_close?: string;
  all_partial?: string;
}

type Pos = "open" | "closed" | "unknown";

@customElement("home-shutter-card")
export class ShutterCard extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @state() private config?: ShutterCardConfig;
  @state() private busy = new Set<string>();

  setConfig(config: ShutterCardConfig) {
    if (!config?.shutters?.length) throw new Error("Add at least one entry under 'shutters'");
    for (const s of config.shutters) if (!s.name) throw new Error("Every shutter needs a 'name'");
    this.config = config;
  }

  getCardSize() {
    return 5;
  }

  getGridOptions() {
    return { columns: 12, rows: "auto" };
  }

  static getConfigElement() {
    return editor("home-shutter-card")();
  }

  static getStubConfig() {
    return { title: "Shutters", shutters: [{ name: "Living room", open: "scene.open", close: "scene.close" }] };
  }

  private position(s: Shutter): Pos {
    if (!s.state) return this.inferred(s);
    const e = this.hass!.states[s.state];
    if (!isAvailable(e)) return "unknown";
    return ["on", "open", "opening"].includes(e.state) ? "open" : "closed";
  }

  /**
   * Without a state entity, push-button switches still tell us the last command:
   * whichever of the open/close channels changed last was pressed last. Both
   * changing together (a restart or reconnect) leaves the state unknown.
   */
  private inferred(s: Shutter): Pos {
    const h = this.hass!;
    const o = s.open ? h.states[s.open] : undefined;
    const c = s.close ? h.states[s.close] : undefined;
    if (!o || !c) return "unknown";
    const time = (e: typeof o) =>
      ["button", "input_button", "scene"].includes(e.entity_id.split(".")[0]) ? Date.parse(e.state) : Date.parse(e.last_changed);
    const to = time(o);
    const tc = time(c);
    if (!Number.isFinite(to) || !Number.isFinite(tc) || Math.abs(to - tc) < 3000) return "unknown";
    return to > tc ? "open" : "closed";
  }

  private async run(key: string, entity: string | undefined, track?: { state?: string; open: boolean }) {
    if (!entity || !this.hass) return;
    this.busy = new Set(this.busy).add(key);
    try {
      await activate(this.hass, entity);
      // Keep an input_boolean in step with the command, since the switches report no state.
      if (track?.state?.startsWith("input_boolean.")) {
        await this.hass.callService("input_boolean", track.open ? "turn_on" : "turn_off", {
          entity_id: track.state,
        });
      }
    } finally {
      setTimeout(() => {
        const b = new Set(this.busy);
        b.delete(key);
        this.busy = b;
      }, 1200);
    }
  }

  private async runAll(entity: string | undefined, open: boolean | null) {
    await this.run("all", entity);
    if (open === null || !this.hass) return;
    const ids = this.config!.shutters.map((s) => s.state).filter((id): id is string => !!id?.startsWith("input_boolean."));
    if (ids.length) await this.hass.callService("input_boolean", open ? "turn_on" : "turn_off", { entity_id: ids });
  }

  /** Columns that give full rows: 4 → 4 (2×2 on phones), 6 → 3, 2 → 2... */
  private columns(n: number) {
    if (n <= 4) return n;
    if (n % 4 === 0) return 4;
    if (n % 3 === 0) return 3;
    return 4;
  }

  /** A window (or door) with two shutter leaves that fold open or close over the glass. */
  private drawing(pos: Pos, door: boolean) {
    const w = 64;
    const h = door ? 96 : 72;
    const leaf = w / 2;
    // Closed: each leaf covers half the opening. Open: leaves fold flat against the wall.
    const open = pos === "open";
    const leafW = open ? 7 : leaf;
    const slats = Math.floor(h / 8);
    const leafShape = (x: number) => svg`
      <g class="leaf">
        <rect x=${x} y="0" width=${leafW} height=${h} rx="2" />
        ${open
          ? nothing
          : Array.from({ length: slats }, (_, i) => svg`<line x1=${x + 3} x2=${x + leafW - 3} y1=${(i + 1) * (h / (slats + 1))} y2=${(i + 1) * (h / (slats + 1))} />`)}
      </g>`;
    return svg`
      <svg viewBox="-12 -6 ${w + 24} ${h + 12}" class="drawing ${pos}" aria-hidden="true">
        <rect class="frame" x="0" y="0" width=${w} height=${h} rx="3" />
        <rect class="glass" x="4" y="4" width=${w - 8} height=${h - 8} rx="2" />
        ${door ? nothing : svg`<line class="mullion" x1=${w / 2} x2=${w / 2} y1="4" y2=${h - 4} />`}
        ${open ? leafShape(-leafW - 2) : leafShape(0)}
        ${open ? leafShape(w + 2) : leafShape(leaf)}
      </svg>`;
  }

  private renderShutter(s: Shutter) {
    const pos = this.position(s);
    const key = s.name;
    const busy = this.busy.has(key);
    const label = pos === "open" ? "Open" : pos === "closed" ? "Closed" : "Unknown";
    return html`
      <div class="shutter ${busy ? "busy" : ""}">
        <button class="pic" @click=${() => moreInfo(this, s.state ?? s.open)} aria-label="${s.name}: ${label}">
          ${this.drawing(pos, !!s.door)}
        </button>
        <div class="name">${s.name}</div>
        <div class="status ${pos}">${label}</div>
        <div class="actions">
          <button
            class="act"
            ?disabled=${!s.open || busy}
            @click=${() => this.run(key, s.open, { state: s.state, open: true })}
            aria-label="Open ${s.name}"
          >
            <ha-icon icon="mdi:window-shutter-open"></ha-icon>
          </button>
          <button
            class="act"
            ?disabled=${!s.close || busy}
            @click=${() => this.run(key, s.close, { state: s.state, open: false })}
            aria-label="Close ${s.name}"
          >
            <ha-icon icon="mdi:window-shutter"></ha-icon>
          </button>
        </div>
      </div>
    `;
  }

  render() {
    if (!this.config || !this.hass) return nothing;
    const c = this.config;
    const allBusy = this.busy.has("all");
    const hasAll = c.all_open || c.all_close || c.all_partial;
    return html`
      <ha-card>
        <div class="head">
          ${c.title ? html`<h1 class="title">${c.title}</h1>` : html`<span></span>`}
          ${hasAll
            ? html`<div class="all">
                ${c.all_open
                  ? html`<button class="chip" ?disabled=${allBusy} @click=${() => this.runAll(c.all_open, true)}>
                      <ha-icon icon="mdi:window-shutter-open"></ha-icon>Open all
                    </button>`
                  : nothing}
                ${c.all_partial
                  ? html`<button class="chip" ?disabled=${allBusy} @click=${() => this.runAll(c.all_partial, null)}>
                      <ha-icon icon="mdi:window-shutter-settings"></ha-icon>Partial
                    </button>`
                  : nothing}
                ${c.all_close
                  ? html`<button class="chip" ?disabled=${allBusy} @click=${() => this.runAll(c.all_close, false)}>
                      <ha-icon icon="mdi:window-shutter"></ha-icon>Close all
                    </button>`
                  : nothing}
              </div>`
            : nothing}
        </div>
        <div class="grid" style="--cols:${this.columns(c.shutters.length)}">${c.shutters.map((s) => this.renderShutter(s))}</div>
      </ha-card>
    `;
  }

  static styles = css`
    ha-card {
      padding: 16px;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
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
    .all {
      display: grid;
      grid-auto-columns: minmax(0, 1fr);
      grid-auto-flow: column;
      gap: 8px;
    }
    .all .chip {
      justify-content: center;
      min-width: 0;
      white-space: nowrap;
    }
    button {
      font: inherit;
      color: inherit;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 36px;
      padding: 0 14px;
      border: 1px solid var(--divider-color);
      border-radius: 18px;
      background: var(--card-background-color);
      color: var(--primary-text-color);
      cursor: pointer;
      font-size: 0.85rem;
    }
    .chip ha-icon {
      --mdc-icon-size: 18px;
      color: var(--primary-color);
    }
    .chip:hover:not([disabled]),
    .act:hover:not([disabled]) {
      background: color-mix(in srgb, var(--primary-color) 10%, transparent);
    }
    button[disabled] {
      opacity: 0.45;
      cursor: default;
    }
    button:focus-visible {
      outline: 2px solid var(--primary-color);
      outline-offset: 2px;
    }
    ha-card {
      container-type: inline-size;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(var(--cols, 3), minmax(0, 1fr));
      gap: 8px;
    }
    /* Four in a row do not fit a phone: two rows of two keep it symmetric. */
    @container (max-width: 420px) {
      .grid[style*="--cols:4"] {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    .shutter {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      padding: 10px 6px;
      border-radius: 16px;
      background: var(--secondary-background-color);
    }
    .shutter.busy .drawing {
      opacity: 0.55;
    }
    .pic {
      all: unset;
      box-sizing: border-box;
      height: 100px; /* same for windows and doors, so every tile lines up */
      display: grid;
      place-items: end center;
      cursor: pointer;
      border-radius: 8px;
    }
    .drawing {
      width: 60px;
      height: auto;
      display: block;
      transition: opacity 0.3s;
    }
    .frame {
      fill: none;
      stroke: var(--secondary-text-color);
      stroke-width: 2;
    }
    .glass {
      fill: color-mix(in srgb, var(--info-color, #4fa3e0) 25%, transparent);
    }
    .mullion {
      stroke: var(--secondary-text-color);
      stroke-width: 1.5;
    }
    .leaf rect {
      fill: var(--primary-color);
      opacity: 0.9;
    }
    .leaf line {
      stroke: var(--card-background-color, #fff);
      stroke-width: 1;
      opacity: 0.55;
    }
    .unknown .leaf rect {
      fill: var(--disabled-text-color, #999);
    }
    .name {
      font-size: 0.9rem;
      font-weight: 500;
      text-align: center;
      color: var(--primary-text-color);
    }
    .status {
      font-size: 0.75rem;
      color: var(--secondary-text-color);
    }
    .status.open {
      color: var(--success-color, #43a047);
    }
    .actions {
      display: flex;
      gap: 6px;
      margin-top: 4px;
    }
    .act {
      display: grid;
      place-items: center;
      width: 38px;
      height: 38px;
      border: none;
      border-radius: 12px;
      background: var(--card-background-color);
      cursor: pointer;
    }
    .act ha-icon {
      --mdc-icon-size: 20px;
      color: var(--primary-text-color);
    }
  `;
}

registerCard("home-shutter-card", "Shutters", "Window shutters drawn open or closed, with open/close buttons");

declare global {
  interface HTMLElementTagNameMap {
    "home-shutter-card": ShutterCard;
  }
}
